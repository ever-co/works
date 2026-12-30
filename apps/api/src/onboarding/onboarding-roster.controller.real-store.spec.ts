import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { RosterProvisionState } from '@ever-works/contracts/api';
import { ROSTER_RUN_STALE_AFTER_MS } from '@ever-works/agent/agents';
import { OnboardingChecklistRepository } from '@ever-works/agent/database';
import { OnboardingChecklist } from '@ever-works/agent/entities';
import { OnboardingRosterController } from './onboarding-roster.controller';
import type { AuthenticatedUser } from '../auth/types/auth.types';

/**
 * "Create my agents" against the real checklist store, where the controller
 * spec's stand-in answers every claim with yes. The store is the part that
 * once refused every press, so only these cases see it.
 */
describe('OnboardingRosterController POST /provision with the real checklist store', () => {
    let dataSource: DataSource;
    let checklists: OnboardingChecklistRepository;

    beforeAll(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [OnboardingChecklist],
            synchronize: true,
        });
        await dataSource.initialize();
        checklists = new OnboardingChecklistRepository(
            dataSource.getRepository(OnboardingChecklist),
        );
    });

    afterAll(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    function controllerFor() {
        const dispatcher = { dispatchRosterProvision: jest.fn(async () => 'handle-1') };
        const controller = new OnboardingRosterController(
            checklists,
            { findByUserAndLanes: jest.fn(async () => []) } as never,
            { getState: jest.fn(async () => ({ state: { profile: { roles: [] } } })) } as never,
            dispatcher as never,
            { getScope: () => ({ tenantId: 'tenant-1', organizationId: null }) } as never,
        );
        return { controller, dispatcher };
    }

    function person(): AuthenticatedUser {
        return { userId: randomUUID() } as AuthenticatedUser;
    }

    const body = { lanes: [{ laneKey: 'coordination', name: 'Coordinator' }] } as never;

    it('starts a run on the first press and stores it', async () => {
        const { controller, dispatcher } = controllerFor();
        const marie = person();

        const result = await controller.provision(marie, body);

        expect(result.state).toBe('queued');
        const row = await checklists.find(marie.userId, null);
        expect(row?.provisioning?.runId).toBe(result.runId);
        expect(dispatcher.dispatchRosterProvision).toHaveBeenCalledTimes(1);
    });

    it('starts exactly one run when two tabs press at once', async () => {
        const { controller, dispatcher } = controllerFor();
        const marie = person();

        const outcomes = await Promise.allSettled([
            controller.provision(marie, body),
            controller.provision(marie, body),
        ]);

        const started = outcomes.filter((outcome) => outcome.status === 'fulfilled');
        const refused = outcomes.filter((outcome) => outcome.status === 'rejected');
        expect(started).toHaveLength(1);
        expect(refused).toHaveLength(1);
        expect((refused[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);
        expect(dispatcher.dispatchRosterProvision).toHaveBeenCalledTimes(1);
    });

    it('refuses a press while the run is still going', async () => {
        const { controller, dispatcher } = controllerFor();
        const marie = person();
        await controller.provision(marie, body);

        await expect(controller.provision(marie, body)).rejects.toBeInstanceOf(ConflictException);
        expect(dispatcher.dispatchRosterProvision).toHaveBeenCalledTimes(1);
    });

    it.each(['ready', 'partial', 'failed'] satisfies RosterProvisionState[])(
        'starts again after a run that ended %s',
        async (ending) => {
            const { controller } = controllerFor();
            const marie = person();
            const first = await controller.provision(marie, body);
            const row = await checklists.find(marie.userId, null);
            if (!row?.provisioning) throw new Error('the first run was not stored');
            await checklists.patch(marie.userId, null, {
                provisioning: {
                    ...row.provisioning,
                    state: ending,
                    finishedAt: new Date().toISOString(),
                },
            });

            const second = await controller.provision(marie, body);

            expect(second.state).toBe('queued');
            expect(second.runId).not.toBe(first.runId);
        },
    );
    async function runStartedAgo(userId: string, ageMs: number): Promise<void> {
        const row = await checklists.find(userId, null);
        if (!row?.provisioning) throw new Error('the first run was not stored');
        const startedAt = new Date(Date.now() - ageMs).toISOString();
        await checklists.patch(userId, null, {
            provisioning: { ...row.provisioning, state: 'creating', startedAt },
        });
    }

    it('starts a new run once a run that never ended is past the stale limit', async () => {
        const { controller, dispatcher } = controllerFor();
        const marie = person();
        const first = await controller.provision(marie, body);
        await runStartedAgo(marie.userId, ROSTER_RUN_STALE_AFTER_MS + 60_000);

        const second = await controller.provision(marie, body);

        expect(second.state).toBe('queued');
        expect(second.runId).not.toBe(first.runId);
        expect(dispatcher.dispatchRosterProvision).toHaveBeenCalledTimes(2);
    });

    it('still refuses while that run is inside the stale limit', async () => {
        const { controller } = controllerFor();
        const marie = person();
        await controller.provision(marie, body);
        await runStartedAgo(marie.userId, ROSTER_RUN_STALE_AFTER_MS - 60_000);

        await expect(controller.provision(marie, body)).rejects.toBeInstanceOf(ConflictException);
    });
});
