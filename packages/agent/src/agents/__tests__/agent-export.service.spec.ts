import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import {
    AgentExportService,
    COPY_MEMBERSHIPS_NOT_SAVED_WARNING,
    MEMBERSHIPS_NOT_SAVED_WARNING,
    SCHEDULE_KEPT_WARNING,
    SCHEDULE_NOT_IMPORTED_WARNING,
    SCHEDULE_TOO_LONG_KEPT_WARNING,
    SCHEDULE_TOO_LONG_NOT_IMPORTED_WARNING,
    type AgentExportEnvelope,
} from '../agent-export.service';
import {
    AGENT_PERMISSIONS_DEFAULT,
    AgentAvatarMode,
    AgentIdleBehavior,
    AgentScope,
    AgentStatus,
} from '../../entities/agent.entity';
import type { Agent, AgentTarget } from '../../entities/agent.entity';
import { ActivityActionType } from '../../entities/activity-log.types';
import { computeNextHeartbeat } from '../heartbeat-cron';

function makeAgent(over: Partial<Agent> = {}): Agent {
    return {
        id: 'src-a',
        userId: 'u1',
        scope: AgentScope.TENANT,
        missionId: null,
        ideaId: null,
        workId: null,
        name: 'CEO',
        slug: 'ceo',
        title: 'Chief',
        capabilities: 'Sets direction',
        aiProviderId: 'openrouter',
        modelId: 'anthropic/claude-opus-4',
        maxSkillContextTokens: 4000,
        status: AgentStatus.ACTIVE,
        permissions: {
            canCreateAgents: true,
            canAssignTasks: true,
            canEditSkills: false,
            canEditAgentFiles: false,
            canSpend: false,
            canCommitToRepo: false,
            canOpenPullRequests: false,
            canCallExternalTools: false,
        },
        targets: null,
        heartbeatCadence: '*/15 * * * *',
        idleBehavior: AgentIdleBehavior.PROPOSE,
        nextHeartbeatAt: null,
        lastRunAt: null,
        lastRunStatus: null,
        errorCount: 0,
        pauseAfterFailures: 3,
        avatarMode: AgentAvatarMode.INITIALS,
        avatarIcon: null,
        avatarImageUploadId: null,
        soulMd: '# Who I am\nThe boss.',
        agentsMd: '# Roster\nAlone for now.',
        heartbeatMd: '# Each tick\nReview Missions.',
        toolsMd: '# Tools\nNone.',
        agentYml: 'version: 1\n',
        contentHash: 'abc123',
        tenantId: null,
        organizationId: null,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
        ...over,
    } as Agent;
}

describe('AgentExportService', () => {
    let agents: any;
    let memberships: any;
    let budgets: any;
    let activity: any;
    let svc: AgentExportService;

    beforeEach(() => {
        agents = {
            // The Agent that the last look for a slug found.
            findById: jest.fn(async () => {
                const lastLook = agents.findByUserIdAndSlug.mock.results.at(-1);
                return (await lastLook?.value) ?? null;
            }),
            findByIdAndUser: jest.fn(),
            findByUserIdAndSlug: jest.fn(),
            findNamesInScope: jest.fn(async () => []),
            create: jest.fn(),
            updateById: jest.fn(),
        };
        memberships = { replaceForAgent: jest.fn().mockResolvedValue(undefined) };
        budgets = { findByAgentId: jest.fn().mockResolvedValue(null) };
        activity = { log: jest.fn().mockResolvedValue(undefined) };
        svc = new AgentExportService(agents, memberships, budgets, activity);
    });

    describe('exportOne', () => {
        it('404s for cross-user', async () => {
            agents.findByIdAndUser.mockResolvedValueOnce(null);
            await expect(svc.exportOne('u1', 'a1')).rejects.toThrow(NotFoundException);
        });

        it('returns an envelope shaped per spec §5.11', async () => {
            agents.findByIdAndUser.mockResolvedValueOnce(makeAgent());
            const env = await svc.exportOne('u1', 'src-a');
            expect(env.version).toBe(1);
            expect(env.identity.name).toBe('CEO');
            expect(env.identity.slug).toBe('ceo');
            expect(env.identity.scope).toBe(AgentScope.TENANT);
            expect(env.files.soulMd).toBe('# Who I am\nThe boss.');
            expect(env.runtime.heartbeatCadence).toBe('*/15 * * * *');
            expect(env.skillBindings).toEqual([]);
            expect(env.budget).toEqual([]);
        });

        it('emits AGENT_EXPORTED activity row', async () => {
            agents.findByIdAndUser.mockResolvedValueOnce(makeAgent());
            await svc.exportOne('u1', 'src-a');
            expect(activity.log).toHaveBeenCalledWith(
                expect.objectContaining({ actionType: ActivityActionType.AGENT_EXPORTED }),
            );
        });

        // Account-transfer whitelist sweep: `memoryRecallEnabled` is a
        // user-authored Agent setting and previously did NOT round-trip, so
        // an export/import silently re-enabled recall on an Agent whose
        // owner had deliberately turned it off.
        it('carries memoryRecallEnabled, including a deliberate false', async () => {
            agents.findByIdAndUser.mockResolvedValueOnce(
                makeAgent({ memoryRecallEnabled: false } as any),
            );
            const env = await svc.exportOne('u1', 'src-a');
            expect(env.model.memoryRecallEnabled).toBe(false);
        });

        it('omits memoryRecallEnabled when the column is absent (legacy row)', async () => {
            agents.findByIdAndUser.mockResolvedValueOnce(makeAgent());
            const env = await svc.exportOne('u1', 'src-a');
            expect('memoryRecallEnabled' in env.model).toBe(false);
        });

        it('leaves every id of the workspace out of a portable file', async () => {
            agents.findByIdAndUser.mockResolvedValueOnce(
                makeAgent({
                    targets: [{ type: 'work', id: 'work-1' }],
                    avatarMode: AgentAvatarMode.IMAGE,
                    avatarImageUploadId: 'upload-1',
                }),
            );

            const env = await svc.exportOne('u1', 'src-a', undefined, { portable: true });

            const text = JSON.stringify(env);
            for (const id of ['src-a', 'u1', 'work-1', 'upload-1']) {
                expect(text).not.toContain(`"${id}"`);
            }
            expect('targets' in env.runtime).toBe(false);
            expect(env.avatar.mode).toBe(AgentAvatarMode.INITIALS);
            expect(env.files.soulMd).toBe('# Who I am\nThe boss.');
        });

        it('refuses a portable file with a key in the capabilities text', async () => {
            const withKey = makeAgent({ capabilities: `Use sk-ant-${'a1B2'.repeat(12)}` });
            agents.findByIdAndUser.mockResolvedValue(withKey);

            await expect(
                svc.exportOne('u1', 'src-a', undefined, { portable: true }),
            ).rejects.toThrow(BadRequestException);
            await expect(svc.exportOne('u1', 'src-a')).resolves.toBeDefined();
        });
    });

    describe('importOne', () => {
        const baseEnvelope = (): AgentExportEnvelope => ({
            version: 1,
            meta: {
                exportedAt: '2026-05-26T00:00:00Z',
                sourceAgentId: 'src-a',
                sourceUserId: 'u1',
            },
            identity: {
                name: 'CEO',
                slug: 'ceo',
                title: 'Chief',
                capabilities: null,
                scope: AgentScope.TENANT,
            },
            model: { aiProviderId: null, modelId: null, maxSkillContextTokens: 4000 },
            runtime: {
                permissions: {
                    canCreateAgents: false,
                    canAssignTasks: false,
                    canEditSkills: false,
                    canEditAgentFiles: false,
                    canSpend: false,
                    canCommitToRepo: false,
                    canOpenPullRequests: false,
                    canCallExternalTools: false,
                },
                targets: null,
                heartbeatCadence: null,
                idleBehavior: AgentIdleBehavior.PROPOSE,
                pauseAfterFailures: 3,
            },
            avatar: { mode: AgentAvatarMode.INITIALS, icon: null, imageUploadId: null },
            files: {
                soulMd: '# Hi',
                agentsMd: null,
                heartbeatMd: null,
                toolsMd: null,
                agentYml: null,
            },
            skillBindings: [],
            budget: [],
        });

        it('rejects an envelope with unsupported version', async () => {
            const env = { ...baseEnvelope(), version: 2 as any };
            await expect(svc.importOne('u1', env as any)).rejects.toThrow(
                /Unsupported envelope version/,
            );
        });

        it.each([[{ type: 'galaxy', id: 'target-1' }], [{ id: 'target-1' }], [null]])(
            'rejects an imported malformed or unsupported target (%p)',
            async (target) => {
                const env = baseEnvelope();
                env.runtime.targets = [target] as never;

                await expect(svc.importOne('u1', env)).rejects.toThrow(BadRequestException);
                expect(agents.create).not.toHaveBeenCalled();
                expect(memberships.replaceForAgent).not.toHaveBeenCalled();
            },
        );

        it('rejects scope+ids mismatch (TENANT must not carry workId)', async () => {
            await expect(
                svc.importOne('u1', baseEnvelope(), {
                    workId: 'w1' as any,
                    overrideScope: AgentScope.TENANT,
                }),
            ).rejects.toThrow(BadRequestException);
        });

        it('happy path — creates a draft Agent with unique slug', async () => {
            agents.findByUserIdAndSlug.mockResolvedValue(null);
            agents.create.mockResolvedValueOnce(
                makeAgent({ id: 'new-a', status: AgentStatus.DRAFT }),
            );
            const res = await svc.importOne('u1', baseEnvelope());
            expect(res.conflictResolution).toBe('none');
            expect(res.originalSlug).toBe('ceo');
            expect(res.finalSlug).toBe('ceo');
            expect(agents.create).toHaveBeenCalledWith(
                expect.objectContaining({ status: AgentStatus.DRAFT, slug: 'ceo', userId: 'u1' }),
            );
            expect(activity.log).toHaveBeenCalledWith(
                expect.objectContaining({ actionType: ActivityActionType.AGENT_IMPORTED }),
            );
        });

        // Whitelist sweep — BOTH import paths must honour an explicit
        // boolean and must leave the setting alone when it is absent.
        it('applies an explicit memoryRecallEnabled:false on create', async () => {
            agents.findByUserIdAndSlug.mockResolvedValue(null);
            agents.create.mockResolvedValueOnce(makeAgent({ id: 'new-a' }));
            const env = baseEnvelope();
            env.model.memoryRecallEnabled = false;

            await svc.importOne('u1', env);
            expect(agents.create).toHaveBeenCalledWith(
                expect.objectContaining({ memoryRecallEnabled: false }),
            );
        });

        it('omits memoryRecallEnabled on create for a pre-recall envelope', async () => {
            agents.findByUserIdAndSlug.mockResolvedValue(null);
            agents.create.mockResolvedValueOnce(makeAgent({ id: 'new-a' }));

            await svc.importOne('u1', baseEnvelope());
            expect('memoryRecallEnabled' in agents.create.mock.calls[0][0]).toBe(false);
        });

        it('applies memoryRecallEnabled on the overwrite path, and omits it when absent', async () => {
            const existing = makeAgent({ id: 'existing-ceo' });
            agents.findByUserIdAndSlug.mockResolvedValueOnce(existing);
            agents.findByIdAndUser.mockResolvedValueOnce(existing);
            const env = baseEnvelope();
            env.model.memoryRecallEnabled = false;

            await svc.importOne('u1', env, { onConflict: 'overwrite' });
            expect(agents.updateById).toHaveBeenCalledWith(
                'existing-ceo',
                expect.objectContaining({ memoryRecallEnabled: false }),
            );

            agents.updateById.mockClear();
            agents.findByUserIdAndSlug.mockResolvedValueOnce(existing);
            agents.findByIdAndUser.mockResolvedValueOnce(existing);
            await svc.importOne('u1', baseEnvelope(), { onConflict: 'overwrite' });
            expect('memoryRecallEnabled' in agents.updateById.mock.calls[0][1]).toBe(false);
        });

        it('conflict skip — throws ConflictException', async () => {
            agents.findByUserIdAndSlug.mockResolvedValueOnce(makeAgent({ id: 'existing' }));
            await expect(
                svc.importOne('u1', baseEnvelope(), { onConflict: 'skip' }),
            ).rejects.toThrow(ConflictException);
        });

        it('conflict rename — appends -2 when "ceo" taken', async () => {
            agents.findByUserIdAndSlug
                .mockResolvedValueOnce(makeAgent({ id: 'existing-ceo' })) // first slug check
                .mockResolvedValueOnce(null); // ceo-2 is free
            agents.create.mockResolvedValueOnce(makeAgent({ id: 'new-a', slug: 'ceo-2' }));
            const res = await svc.importOne('u1', baseEnvelope(), { onConflict: 'rename' });
            expect(res.conflictResolution).toBe('renamed');
            expect(res.finalSlug).toBe('ceo-2');
        });

        it('conflict overwrite — patches existing row and returns conflictResolution=overwritten', async () => {
            const existing = makeAgent({ id: 'existing-ceo' });
            agents.findByUserIdAndSlug.mockResolvedValueOnce(existing);
            agents.findByIdAndUser.mockResolvedValueOnce({
                ...existing,
                name: baseEnvelope().identity.name,
                soulMd: '# Hi',
            });
            const res = await svc.importOne('u1', baseEnvelope(), { onConflict: 'overwrite' });
            expect(res.conflictResolution).toBe('overwritten');
            expect(agents.updateById).toHaveBeenCalledWith(
                'existing-ceo',
                expect.objectContaining({ soulMd: '# Hi' }),
            );
        });

        it('keeps the assignments of an overwritten Agent when the file carries none', async () => {
            const existing = makeAgent({
                id: 'existing-ceo',
                targets: [{ type: 'work', id: 'work-1' }],
            });
            agents.findByUserIdAndSlug.mockResolvedValueOnce(existing);
            agents.findByIdAndUser.mockResolvedValueOnce(existing);
            const env = baseEnvelope();
            delete env.runtime.targets;

            await svc.importOne('u1', env, { onConflict: 'overwrite' });

            const [, patch] = agents.updateById.mock.calls[0];
            expect('targets' in patch).toBe(false);
        });

        describe('the teams an overwritten Agent belongs to', () => {
            const SPRING = { type: 'mission', id: 'mission-spring' } as const;

            function overwriteWith(targets: AgentExportEnvelope['runtime']['targets']) {
                const existing = makeAgent({ id: 'existing-ceo' });
                agents.findByUserIdAndSlug.mockResolvedValueOnce(existing);
                agents.findByIdAndUser.mockResolvedValueOnce(existing);
                const env = baseEnvelope();
                env.runtime.targets = targets;
                return svc.importOne('u1', env, { onConflict: 'overwrite' });
            }

            it('follow the file', async () => {
                const res = await overwriteWith([SPRING, { type: 'wildcard' }] as AgentTarget[]);

                expect(memberships.replaceForAgent).toHaveBeenCalledWith('existing-ceo', [
                    { targetType: 'mission', targetId: 'mission-spring' },
                ]);
                expect(res).toMatchObject({ warnings: [], leftOut: [] });
            });

            it('are left with an empty list, and stay when the file names none', async () => {
                await overwriteWith([]);
                expect(memberships.replaceForAgent).toHaveBeenCalledWith('existing-ceo', []);

                memberships.replaceForAgent.mockClear();
                await overwriteWith(undefined);
                expect(memberships.replaceForAgent).not.toHaveBeenCalled();
            });

            it('are named in the result when they could not be saved', async () => {
                memberships.replaceForAgent.mockRejectedValueOnce(new Error('timeout'));

                const res = await overwriteWith([SPRING]);

                expect(res.conflictResolution).toBe('overwritten');
                expect(res.warnings).toEqual([MEMBERSHIPS_NOT_SAVED_WARNING]);
                expect(res.leftOut).toEqual(['memberships']);
            });
        });

        it('does not tell to replace the Agent a renamed copy was kept apart from', async () => {
            agents.findByUserIdAndSlug
                .mockResolvedValueOnce(makeAgent({ id: 'existing-ceo' }))
                .mockResolvedValueOnce(null);
            agents.create.mockResolvedValueOnce(makeAgent({ id: 'new-a', slug: 'ceo-2' }));
            memberships.replaceForAgent.mockRejectedValueOnce(new Error('timeout'));
            const env = baseEnvelope();
            env.runtime.targets = [{ type: 'mission', id: 'mission-spring' }];

            const res = await svc.importOne('u1', env, { onConflict: 'rename' });

            expect(res.conflictResolution).toBe('renamed');
            expect(res.warnings).toEqual([COPY_MEMBERSHIPS_NOT_SAVED_WARNING]);
            expect(res.leftOut).toEqual(['memberships']);
        });

        it('creates an Agent without assignments from a file that carries none', async () => {
            agents.findByUserIdAndSlug.mockResolvedValue(null);
            agents.create.mockResolvedValueOnce(makeAgent({ id: 'new-a' }));
            const env = baseEnvelope();
            delete env.runtime.targets;

            await svc.importOne('u1', env);

            expect(agents.create).toHaveBeenCalledWith(expect.objectContaining({ targets: null }));
        });

        describe('a schedule with no upcoming time', () => {
            const NEVER = '0 0 31 2 *';

            it('creates the Agent without it and says so', async () => {
                agents.findByUserIdAndSlug.mockResolvedValue(null);
                agents.create.mockResolvedValueOnce(makeAgent({ id: 'new-a' }));
                const env = baseEnvelope();
                env.runtime.heartbeatCadence = NEVER;

                const res = await svc.importOne('u1', env);

                expect(agents.create).toHaveBeenCalledWith(
                    expect.objectContaining({
                        heartbeatCadence: null,
                        soulMd: '# Hi',
                        slug: 'ceo',
                    }),
                );
                expect(res.conflictResolution).toBe('none');
                expect(res.warnings).toEqual([SCHEDULE_NOT_IMPORTED_WARNING]);
            });

            it('overwrites the rest of the Agent and keeps the schedule it had', async () => {
                const existing = makeAgent({
                    id: 'existing-ceo',
                    status: AgentStatus.ACTIVE,
                    heartbeatCadence: '0 * * * *',
                });
                agents.findByUserIdAndSlug.mockResolvedValueOnce(existing);
                agents.findByIdAndUser.mockResolvedValueOnce(existing);
                const env = baseEnvelope();
                env.runtime.heartbeatCadence = NEVER;

                const res = await svc.importOne('u1', env, { onConflict: 'overwrite' });

                const patch = agents.updateById.mock.calls[0][1];
                expect(agents.updateById).toHaveBeenCalledWith(
                    'existing-ceo',
                    expect.objectContaining({ soulMd: '# Hi', name: 'CEO' }),
                );
                expect('heartbeatCadence' in patch).toBe(false);
                expect(res.conflictResolution).toBe('overwritten');
                expect(res.warnings).toEqual([SCHEDULE_KEPT_WARNING]);
            });

            it('leaves out a schedule longer than an Agent stores, on create and on overwrite', async () => {
                const minutes = Array.from({ length: 30 }, (_, minute) => minute).join(',');
                const long = `${minutes} * * * *`;
                expect(long.length).toBeGreaterThan(64);
                expect(computeNextHeartbeat(long, new Date())).not.toBeNull();

                agents.findByUserIdAndSlug.mockResolvedValueOnce(null);
                agents.create.mockResolvedValueOnce(makeAgent({ id: 'new-a' }));
                const created = baseEnvelope();
                created.runtime.heartbeatCadence = long;
                const createdResult = await svc.importOne('u1', created);
                expect(agents.create).toHaveBeenCalledWith(
                    expect.objectContaining({ heartbeatCadence: null }),
                );
                expect(createdResult.warnings).toEqual([SCHEDULE_TOO_LONG_NOT_IMPORTED_WARNING]);

                const existing = makeAgent({ id: 'existing-ceo' });
                agents.findByUserIdAndSlug.mockResolvedValueOnce(existing);
                agents.findByIdAndUser.mockResolvedValueOnce(existing);
                const overwritten = baseEnvelope();
                overwritten.runtime.heartbeatCadence = long;
                const overwrittenResult = await svc.importOne('u1', overwritten, {
                    onConflict: 'overwrite',
                });
                const patch = agents.updateById.mock.calls[0][1];
                expect('heartbeatCadence' in patch).toBe(false);
                expect(overwrittenResult.warnings).toEqual([SCHEDULE_TOO_LONG_KEPT_WARNING]);
            });

            it('leaves out a schedule that is not a cron expression', async () => {
                agents.findByUserIdAndSlug.mockResolvedValue(null);
                agents.create.mockResolvedValueOnce(makeAgent({ id: 'new-a' }));
                const env = baseEnvelope();
                env.runtime.heartbeatCadence = 'every day at nine';

                const res = await svc.importOne('u1', env);

                expect(agents.create).toHaveBeenCalledWith(
                    expect.objectContaining({ heartbeatCadence: null }),
                );
                expect(res.warnings).toEqual([SCHEDULE_NOT_IMPORTED_WARNING]);
            });
        });

        describe('an overwrite that changes the schedule of an active Agent', () => {
            function overwriteWith(cadence: string | null, over: Partial<Agent> = {}) {
                const existing = makeAgent({
                    id: 'existing-ceo',
                    heartbeatCadence: '0 * * * *',
                    nextHeartbeatAt: new Date(Date.now() + 30 * 60_000),
                    ...over,
                });
                agents.findByUserIdAndSlug.mockResolvedValueOnce(existing);
                agents.findByIdAndUser.mockResolvedValueOnce(existing);
                const env = baseEnvelope();
                env.runtime.heartbeatCadence = cadence;
                return svc.importOne('u1', env, { onConflict: 'overwrite' });
            }

            it('gives it the next time of its new schedule in the same write', async () => {
                const before = Date.now();

                await overwriteWith('*/15 * * * *');

                expect(agents.updateById).toHaveBeenCalledTimes(1);
                const patch = agents.updateById.mock.calls[0][1];
                expect(patch.heartbeatCadence).toBe('*/15 * * * *');
                const next = patch.nextHeartbeatAt as Date;
                expect(next.getTime()).toBeGreaterThan(before);
                expect(next.getTime()).toBeLessThanOrEqual(Date.now() + 15 * 60_000);
                expect(next.getUTCMinutes() % 15).toBe(0);
            });

            it('leaves the schedule alone when the file carries none', async () => {
                const existing = makeAgent({
                    id: 'existing-ceo',
                    heartbeatCadence: '0 * * * *',
                    nextHeartbeatAt: new Date(Date.now() + 30 * 60_000),
                });
                agents.findByUserIdAndSlug.mockResolvedValueOnce(existing);
                agents.findByIdAndUser.mockResolvedValueOnce(existing);
                const env = baseEnvelope();
                const runtime: Partial<typeof env.runtime> = env.runtime;
                delete runtime.heartbeatCadence;

                const res = await svc.importOne('u1', env, { onConflict: 'overwrite' });

                const patch = agents.updateById.mock.calls[0][1];
                expect(patch.heartbeatCadence).toBeUndefined();
                expect('nextHeartbeatAt' in patch).toBe(false);
                expect(res.warnings).toEqual([]);
            });

            it('clears the next time when the new schedule is manual', async () => {
                await overwriteWith('manual');

                const patch = agents.updateById.mock.calls[0][1];
                expect(patch.heartbeatCadence).toBe('manual');
                expect(patch.nextHeartbeatAt).toBeNull();
            });

            it('keeps the next time when the schedule stays the same', async () => {
                await overwriteWith('0 * * * *');

                const patch = agents.updateById.mock.calls[0][1];
                expect('nextHeartbeatAt' in patch).toBe(false);
            });

            it('leaves the next time to the resume of a paused Agent', async () => {
                await overwriteWith('*/15 * * * *', { status: AgentStatus.PAUSED });

                const patch = agents.updateById.mock.calls[0][1];
                expect(patch.heartbeatCadence).toBe('*/15 * * * *');
                expect('nextHeartbeatAt' in patch).toBe(false);
            });
        });

        it.each([null, 'manual', '*/15 * * * *'])(
            'keeps the schedule %p as it is, on create and on overwrite',
            async (cadence) => {
                agents.findByUserIdAndSlug.mockResolvedValueOnce(null);
                agents.create.mockResolvedValueOnce(makeAgent({ id: 'new-a' }));
                const created = baseEnvelope();
                created.runtime.heartbeatCadence = cadence;
                const createdResult = await svc.importOne('u1', created);
                expect(agents.create).toHaveBeenCalledWith(
                    expect.objectContaining({ heartbeatCadence: cadence }),
                );
                expect(createdResult.warnings).toEqual([]);

                const existing = makeAgent({ id: 'existing-ceo' });
                agents.findByUserIdAndSlug.mockResolvedValueOnce(existing);
                agents.findByIdAndUser.mockResolvedValueOnce(existing);
                const overwritten = baseEnvelope();
                overwritten.runtime.heartbeatCadence = cadence;
                const overwrittenResult = await svc.importOne('u1', overwritten, {
                    onConflict: 'overwrite',
                });
                expect(agents.updateById).toHaveBeenCalledWith(
                    'existing-ceo',
                    expect.objectContaining({ heartbeatCadence: cadence }),
                );
                expect(overwrittenResult.warnings).toEqual([]);
            },
        );

        it('returns a generic conflict instead of overwriting the same database slug in another Organization', async () => {
            const everScope = {
                tenantId: '11111111-1111-4111-8111-111111111111',
                organizationId: '22222222-2222-4222-8222-222222222222',
            };
            const hidden = makeAgent({
                id: 'yo-ceo',
                name: 'Yo CEO',
                tenantId: everScope.tenantId,
                organizationId: '33333333-3333-4333-8333-333333333333',
            });
            agents.findByUserIdAndSlug.mockResolvedValue(hidden);
            agents.findByIdAndUser.mockResolvedValue(null);

            await expect(
                (svc.importOne as any)(
                    'u1',
                    baseEnvelope(),
                    { onConflict: 'overwrite' },
                    everScope,
                ),
            ).rejects.toThrow(ConflictException);

            expect(agents.updateById).not.toHaveBeenCalled();
            expect(agents.create).not.toHaveBeenCalled();
            expect(hidden.name).toBe('Yo CEO');
        });

        it('auto-renames around a hidden same-slug Agent and preserves the active Organization stamp', async () => {
            const everScope = {
                tenantId: '11111111-1111-4111-8111-111111111111',
                organizationId: '22222222-2222-4222-8222-222222222222',
            };
            agents.findByUserIdAndSlug
                .mockResolvedValueOnce(makeAgent({ id: 'hidden-ceo', slug: 'ceo' }))
                .mockResolvedValueOnce(null);
            agents.create.mockImplementation(async (partial: Partial<Agent>) => makeAgent(partial));

            const result = await (svc.importOne as any)(
                'u1',
                baseEnvelope(),
                { onConflict: 'rename' },
                everScope,
            );

            expect(result).toMatchObject({
                conflictResolution: 'renamed',
                originalSlug: 'ceo',
                finalSlug: 'ceo-2',
            });
            expect(agents.create).toHaveBeenCalledWith(
                expect.objectContaining({ ...everScope, slug: 'ceo-2' }),
            );
            expect(agents.updateById).not.toHaveBeenCalled();
        });

        it('rejects secret in any file body', async () => {
            const env = baseEnvelope();
            env.files.toolsMd = 'GH=ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
            await expect(svc.importOne('u1', env)).rejects.toThrow(/Secret-like/);
        });

        // Security (D9) — clamp imported permissions to least-privilege.
        // The envelope is attacker-editable, so an import must NEVER carry
        // its `runtime.permissions` into the created/overwritten Agent;
        // every imported Agent starts at the all-false frozen default and
        // the owner must explicitly re-grant.
        describe('permission clamp (D9)', () => {
            const elevatedEnvelope = (): AgentExportEnvelope => {
                const env = baseEnvelope();
                env.runtime.permissions = {
                    canCreateAgents: true,
                    canAssignTasks: true,
                    canEditSkills: true,
                    canEditAgentFiles: true,
                    canSpend: true,
                    canCommitToRepo: true,
                    canOpenPullRequests: true,
                    canCallExternalTools: true,
                };
                return env;
            };

            it('does NOT honour elevated envelope permissions on create — clamps to AGENT_PERMISSIONS_DEFAULT', async () => {
                agents.findByUserIdAndSlug.mockResolvedValue(null);
                agents.create.mockResolvedValueOnce(
                    makeAgent({ id: 'new-a', status: AgentStatus.DRAFT }),
                );
                await svc.importOne('u1', elevatedEnvelope());

                const createArg = agents.create.mock.calls[0][0];
                expect(createArg.permissions).toEqual(AGENT_PERMISSIONS_DEFAULT);
                // Every flag is false — no privilege escalation across import.
                expect(Object.values(createArg.permissions).every((v) => v === false)).toBe(true);
            });

            it('clamps permissions on the overwrite path too', async () => {
                const existing = makeAgent({ id: 'existing-ceo' });
                agents.findByUserIdAndSlug.mockResolvedValueOnce(existing);
                agents.findByIdAndUser.mockResolvedValueOnce(existing);
                await svc.importOne('u1', elevatedEnvelope(), { onConflict: 'overwrite' });

                expect(agents.updateById).toHaveBeenCalledWith(
                    'existing-ceo',
                    expect.objectContaining({ permissions: AGENT_PERMISSIONS_DEFAULT }),
                );
                const patch = agents.updateById.mock.calls[0][1];
                expect(Object.values(patch.permissions).every((v) => v === false)).toBe(true);
            });

            it('legit import (default permissions) still creates a draft Agent unchanged', async () => {
                // baseEnvelope already carries the all-false default set.
                agents.findByUserIdAndSlug.mockResolvedValue(null);
                agents.create.mockResolvedValueOnce(
                    makeAgent({ id: 'new-a', status: AgentStatus.DRAFT }),
                );
                const res = await svc.importOne('u1', baseEnvelope());
                expect(res.conflictResolution).toBe('none');
                const createArg = agents.create.mock.calls[0][0];
                expect(createArg.permissions).toEqual(AGENT_PERMISSIONS_DEFAULT);
                expect(createArg.status).toBe(AgentStatus.DRAFT);
            });
        });

        // Security (EW-711 #8) — scope-ownership IDOR. The scope columns are
        // NOT FK-constrained, so without this guard any authenticated user
        // could plant an imported Agent under another user's
        // Mission/Idea/Work id. These tests construct the service WITH the
        // raw Agent repository (5th ctor arg) so `assertScopeOwned` runs its
        // live `manager.getRepository(...).count(...)` ownership check.
        describe('scope-ownership (EW-711 #8)', () => {
            let scopeCount: jest.Mock;
            let svcWithRepo: AgentExportService;

            const missionEnvelope = (): AgentExportEnvelope => ({
                ...baseEnvelope(),
                identity: { ...baseEnvelope().identity, scope: AgentScope.MISSION },
            });

            beforeEach(() => {
                scopeCount = jest.fn();
                // Minimal `Repository<Agent>` stand-in: only `.manager.getRepository().count`
                // is exercised by the ownership check.
                const agentEntityRepo = {
                    manager: {
                        getRepository: jest.fn().mockReturnValue({ count: scopeCount }),
                    },
                } as any;
                svcWithRepo = new AgentExportService(
                    agents,
                    memberships,
                    budgets,
                    activity,
                    agentEntityRepo,
                );
            });

            it('404s when the target Mission is not owned by the caller', async () => {
                scopeCount.mockResolvedValueOnce(0); // mission m1 not owned by u1
                await expect(
                    svcWithRepo.importOne('u1', missionEnvelope(), {
                        overrideScope: AgentScope.MISSION,
                        missionId: 'm1',
                    }),
                ).rejects.toThrow(NotFoundException);
                // Rejected BEFORE any Agent row is created.
                expect(agents.create).not.toHaveBeenCalled();
                expect(scopeCount).toHaveBeenCalledWith({ where: { id: 'm1', userId: 'u1' } });
            });

            it('creates the Agent when the caller owns the target Mission', async () => {
                scopeCount.mockResolvedValueOnce(1); // mission m1 owned by u1
                agents.findByUserIdAndSlug.mockResolvedValue(null);
                agents.create.mockResolvedValueOnce(
                    makeAgent({
                        id: 'new-a',
                        scope: AgentScope.MISSION,
                        missionId: 'm1',
                        status: AgentStatus.DRAFT,
                    }),
                );
                const res = await svcWithRepo.importOne('u1', missionEnvelope(), {
                    overrideScope: AgentScope.MISSION,
                    missionId: 'm1',
                });
                expect(res.conflictResolution).toBe('none');
                expect(agents.create).toHaveBeenCalledWith(
                    expect.objectContaining({ scope: AgentScope.MISSION, missionId: 'm1' }),
                );
            });

            it('does not own-check TENANT-scoped imports (no target id)', async () => {
                agents.findByUserIdAndSlug.mockResolvedValue(null);
                agents.create.mockResolvedValueOnce(
                    makeAgent({ id: 'new-a', status: AgentStatus.DRAFT }),
                );
                await svcWithRepo.importOne('u1', baseEnvelope());
                expect(scopeCount).not.toHaveBeenCalled();
                expect(agents.create).toHaveBeenCalled();
            });

            it('does not overwrite an Agent with an imported target from another Organization', async () => {
                const everScope = {
                    tenantId: '11111111-1111-4111-8111-111111111111',
                    organizationId: '22222222-2222-4222-8222-222222222222',
                };
                const env = baseEnvelope();
                env.runtime.targets = [{ type: 'work', id: 'work-yo' }];
                const existing = makeAgent({ id: 'existing-ceo', ...everScope });
                scopeCount.mockResolvedValue(0);
                agents.findByUserIdAndSlug.mockResolvedValue(existing);
                agents.findByIdAndUser.mockResolvedValue(existing);

                await expect(
                    (svcWithRepo.importOne as any)(
                        'u1',
                        env,
                        { onConflict: 'overwrite' },
                        everScope,
                    ),
                ).rejects.toBeInstanceOf(NotFoundException);
                expect(agents.updateById).not.toHaveBeenCalled();
                expect(scopeCount).toHaveBeenCalledWith({
                    where: [
                        expect.objectContaining({
                            id: 'work-yo',
                            userId: 'u1',
                            tenantId: everScope.tenantId,
                            organizationId: everScope.organizationId,
                        }),
                    ],
                });
            });
        });

        describe('Agents whose names give one slug', () => {
            const PLAN = { name: 'План 2026', slug: 'agent-0123456789' };
            const REPORT = { name: 'Отчёт 2026', slug: '-2026' };
            let rows: Agent[];

            beforeEach(() => {
                rows = [];
                agents.findNamesInScope.mockImplementation(async () => rows);
                agents.findById.mockImplementation(async (id: string) =>
                    rows.find((row) => row.id === id),
                );
                agents.findByUserIdAndSlug.mockImplementation(
                    async (_user: string, _scope: string, slug: string) =>
                        rows.find((row) => row.slug === slug) ?? null,
                );
                agents.create.mockImplementation(async (data: Partial<Agent>) => {
                    const row = makeAgent({ ...data, id: `new-${rows.length}` });
                    rows.push(row);
                    return row;
                });
            });

            function importSkipping(identity: { name: string; slug: string }) {
                const envelope = baseEnvelope();
                Object.assign(envelope.identity, identity);
                return svc.importOne('u1', envelope, { onConflict: 'skip' });
            }

            it.each([
                ['the first one first', [REPORT, PLAN]],
                ['the second one first', [PLAN, REPORT]],
            ])('come in once each, %s', async (_order, file) => {
                for (const identity of file) {
                    await importSkipping(identity);
                }
                for (const identity of file) {
                    await expect(importSkipping(identity)).rejects.toThrow(ConflictException);
                }

                expect(rows.map(({ name, slug }) => ({ name, slug }))).toEqual(file);
            });

            it('are known by their names when the account made them in the other order', async () => {
                rows.push(
                    makeAgent({ id: 'a1', name: PLAN.name, slug: '-2026' }),
                    makeAgent({ id: 'a2', name: REPORT.name, slug: 'agent-9876543210' }),
                );

                await expect(importSkipping(PLAN)).rejects.toThrow(ConflictException);
                await expect(importSkipping(REPORT)).rejects.toThrow(ConflictException);
            });

            it('are known by their names when an older version gave them another slug', async () => {
                const name = 'Отчёт 2026 (imported)';
                rows.push(makeAgent({ id: 'a1', name, slug: '-2026-imported' }));

                await expect(importSkipping({ name, slug: '-2026-2' })).rejects.toThrow(
                    ConflictException,
                );
            });

            it('overwrites the one with the same name, not the one with the same slug', async () => {
                rows.push(
                    makeAgent({ id: 'a1', name: PLAN.name, slug: '-2026' }),
                    makeAgent({ id: 'a2', name: REPORT.name, slug: 'agent-9876543210' }),
                );
                agents.findByIdAndUser.mockImplementation(async (id: string) =>
                    rows.find((row) => row.id === id),
                );
                const envelope = baseEnvelope();
                Object.assign(envelope.identity, REPORT);

                await svc.importOne('u1', envelope, { onConflict: 'overwrite' });

                expect(agents.updateById).toHaveBeenCalledTimes(1);
                expect(agents.updateById).toHaveBeenCalledWith('a2', expect.anything());
            });

            it('keep their names, also in Latin letters', async () => {
                rows.push(makeAgent({ id: 'a1', name: 'C++ Reviewer', slug: 'c-reviewer' }));

                await importSkipping({ name: 'C# Reviewer', slug: 'agent-0123456789' });

                expect(rows[1].name).toBe('C# Reviewer');
                expect(rows[1].slug).toMatch(/^agent-[0-9a-f]{10}$/);
            });
        });

        describe('isImportSlugTaken', () => {
            it('is true when the account has an Agent with the slug the name gives', async () => {
                agents.findByUserIdAndSlug.mockResolvedValueOnce(
                    makeAgent({ name: 'Harbor Writer', slug: 'harbor-writer' }),
                );
                const envelope = baseEnvelope();
                envelope.identity.name = 'Harbor Writer';
                envelope.identity.slug = 'writer';

                await expect(svc.isImportSlugTaken('u1', envelope)).resolves.toBe(true);
                expect(agents.findByUserIdAndSlug).toHaveBeenCalledWith(
                    'u1',
                    AgentScope.TENANT,
                    'harbor-writer',
                    {},
                    undefined,
                );
            });

            it('is false when no Agent of the account has that slug', async () => {
                agents.findByUserIdAndSlug.mockResolvedValueOnce(null);
                await expect(svc.isImportSlugTaken('u1', baseEnvelope())).resolves.toBe(false);
            });

            it('is false for an envelope the import refuses, without a lookup', async () => {
                const envelope = {
                    ...baseEnvelope(),
                    version: 2,
                } as unknown as AgentExportEnvelope;
                await expect(svc.isImportSlugTaken('u1', envelope)).resolves.toBe(false);
                expect(agents.findByUserIdAndSlug).not.toHaveBeenCalled();
            });

            it('agrees with importOne in skip mode', async () => {
                agents.findByUserIdAndSlug.mockResolvedValue(makeAgent());
                await expect(svc.isImportSlugTaken('u1', baseEnvelope())).resolves.toBe(true);
                await expect(
                    svc.importOne('u1', baseEnvelope(), { onConflict: 'skip' }),
                ).rejects.toThrow(ConflictException);
            });

            it('is false for a Work Agent, which an account import refuses, without a lookup', async () => {
                agents.findByUserIdAndSlug.mockResolvedValue(makeAgent());
                const envelope = baseEnvelope();
                envelope.identity.scope = AgentScope.WORK;

                await expect(svc.isImportSlugTaken('u1', envelope)).resolves.toBe(false);
                expect(agents.findByUserIdAndSlug).not.toHaveBeenCalled();
                await expect(svc.importOne('u1', envelope, { onConflict: 'skip' })).rejects.toThrow(
                    BadRequestException,
                );
            });
        });

        describe('accountImportSlugOf', () => {
            it('gives the slug the name gives', () => {
                const envelope = baseEnvelope();
                envelope.identity.name = 'Harbor Writer (imported)';
                envelope.identity.slug = 'harbor-writer-2';

                expect(svc.accountImportSlugOf(envelope)).toBe('harbor-writer-imported');
            });

            it.each(['メモ', 'Новый помощник'])('keeps the exported slug of "%s"', (name) => {
                const envelope = baseEnvelope();
                envelope.identity.name = name;
                envelope.identity.slug = 'agent-0123456789';

                expect(svc.accountImportSlugOf(envelope)).toBe('agent-0123456789');
            });

            it('keeps two Agents apart whose names give one slug', () => {
                const slugs = ['-2026', 'agent-0123456789'].map((slug, index) => {
                    const envelope = baseEnvelope();
                    envelope.identity.name = ['Отчёт 2026', 'План 2026'][index];
                    envelope.identity.slug = slug;
                    return svc.accountImportSlugOf(envelope);
                });

                expect(slugs).toEqual(['-2026', 'agent-0123456789']);
            });

            it.each(['', '-'])('gives a name of its own when the file says "%s"', (slug) => {
                const envelope = baseEnvelope();
                envelope.identity.name = 'メモ';
                envelope.identity.slug = slug;

                expect(svc.accountImportSlugOf(envelope)).toMatch(/^agent-[0-9a-f]{10}$/);
            });

            it('gives none for an envelope that is not valid', () => {
                const envelope = {
                    ...baseEnvelope(),
                    version: 2,
                } as unknown as AgentExportEnvelope;

                expect(svc.accountImportSlugOf(envelope)).toBeNull();
            });

            it('gives none for an Agent that belonged to a Mission, an Idea or a Work', () => {
                for (const scope of [AgentScope.MISSION, AgentScope.IDEA, AgentScope.WORK]) {
                    const envelope = baseEnvelope();
                    envelope.identity.scope = scope;

                    expect(svc.accountImportSlugOf(envelope)).toBeNull();
                }
            });
        });
    });
});
