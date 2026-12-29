import { BadRequestException } from '@nestjs/common';
import { NotificationService, NOTIFICATION_FANOUT_EVENT } from './notification.service';
import { NotificationType, NotificationCategory } from '@src/entities/notification.types';
function makeRepository(overrides: Record<string, jest.Mock> = {}) {
    return {
        findByDeduplicationKey: jest.fn(),
        create: jest.fn(),
        findByUserId: jest.fn(),
        getUnreadCount: jest.fn(),
        findByIdAndUserId: jest.fn(),
        markAsRead: jest.fn(),
        markAllAsRead: jest.fn(),
        dismiss: jest.fn(),
        getPersistentNotifications: jest.fn(),
        clearDeduplicationKey: jest.fn(),
        releaseDeduplicationKey: jest.fn(),
        deleteExpired: jest.fn(),
        deleteOlderThan: jest.fn(),
        ...overrides,
    };
}

function makeService(repoOverrides: Record<string, jest.Mock> = {}) {
    const repository = makeRepository(repoOverrides);
    const service = new NotificationService(repository as any);
    return { service, repository };
}

describe('NotificationService', () => {
    it('creates a fresh PAYG cap notification in each billing cycle', async () => {
        const rows: Array<Record<string, any>> = [];
        const repository = makeRepository({
            findByDeduplicationKey: jest.fn(async (userId: string, key: string) =>
                rows.find((row) => row.userId === userId && row.deduplicationKey === key),
            ),
            create: jest.fn(async (dto: Record<string, any>) => {
                const row = { id: `n${rows.length + 1}`, isDismissed: false, ...dto };
                rows.push(row);
                return row;
            }),
        });
        const service = new NotificationService(repository as any);

        await service.notifyPaygCapThreshold({
            userId: 'u1',
            percent: 80,
            usedCredits: 800,
            capCredits: 1000,
            periodEnd: new Date('2026-09-01T00:00:00.000Z'),
        });
        await service.notifyPaygCapThreshold({
            userId: 'u1',
            percent: 80,
            usedCredits: 800,
            capCredits: 1000,
            periodEnd: new Date('2026-10-01T00:00:00.000Z'),
        });

        expect(rows).toHaveLength(2);
        expect(rows[0].deduplicationKey).not.toBe(rows[1].deduplicationKey);
    });

    it('tells about the account-wide cap once per month and threshold, and says what stops', async () => {
        const rows: Array<Record<string, any>> = [];
        const repository = makeRepository({
            findByDeduplicationKey: jest.fn(async (userId: string, key: string) =>
                rows.find((row) => row.userId === userId && row.deduplicationKey === key),
            ),
            create: jest.fn(async (dto: Record<string, any>) => {
                const row = { id: `n${rows.length + 1}`, isDismissed: false, ...dto };
                rows.push(row);
                return row;
            }),
        });
        const service = new NotificationService(repository as any);
        const reached = {
            userId: 'u1',
            threshold: 100 as const,
            currentSpendCents: 5_012,
            capCents: 5_000,
            currency: 'usd',
            allowOverage: false,
        };

        await service.notifyAccountBudgetThreshold({
            ...reached,
            periodStart: new Date('2026-12-01T00:00:00.000Z'),
        });
        await service.notifyAccountBudgetThreshold({
            ...reached,
            periodStart: new Date('2026-12-01T00:00:00.000Z'),
        });
        await service.notifyAccountBudgetThreshold({
            ...reached,
            allowOverage: true,
            periodStart: new Date('2027-01-01T00:00:00.000Z'),
        });

        expect(rows).toHaveLength(2);
        expect(rows[0]).toMatchObject({
            title: 'Monthly spending cap reached',
            actionUrl: '/settings/work-agent#account-budgets',
        });
        expect(rows[0].message).toContain('spent $50.12 of its monthly cap of $50.00');
        expect(rows[0].message).toContain('are stopped until next month');
        expect(rows[1].message).toContain('Overage is allowed, so nothing stops.');
    });

    describe('create — deduplication', () => {
        it('returns the existing notification when one with the dedup key is present and not dismissed', async () => {
            const existing = { id: 'n1', isDismissed: false };
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(existing),
                create: jest.fn(),
            });

            const result = await service.create({
                userId: 'u1',
                type: NotificationType.INFO,
                category: NotificationCategory.SYSTEM,
                title: 't',
                message: 'm',
                deduplicationKey: 'dk-1',
            } as any);

            expect(result).toBe(existing);
            expect(repository.findByDeduplicationKey).toHaveBeenCalledWith('u1', 'dk-1');
            expect(repository.create).not.toHaveBeenCalled();
        });

        it('proceeds to create when the existing dedup-keyed notification IS dismissed', async () => {
            const existing = { id: 'n1', isDismissed: true };
            const created = { id: 'n2' };
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(existing),
                create: jest.fn().mockResolvedValue(created),
            });

            const result = await service.create({
                userId: 'u1',
                type: NotificationType.INFO,
                category: NotificationCategory.SYSTEM,
                title: 't',
                message: 'm',
                deduplicationKey: 'dk-1',
            } as any);

            expect(result).toBe(created);
            expect(repository.create).toHaveBeenCalledTimes(1);
        });

        it('skips the dedup lookup entirely when dto.deduplicationKey is missing', async () => {
            const created = { id: 'n2' };
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn(),
                create: jest.fn().mockResolvedValue(created),
            });

            await service.create({
                userId: 'u1',
                type: NotificationType.INFO,
                category: NotificationCategory.SYSTEM,
                title: 't',
                message: 'm',
            } as any);

            expect(repository.findByDeduplicationKey).not.toHaveBeenCalled();
            expect(repository.create).toHaveBeenCalledTimes(1);
        });

        it('proceeds to create when no existing notification matches the dedup key', async () => {
            const created = { id: 'n3' };
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue(created),
            });

            const result = await service.create({
                userId: 'u1',
                type: NotificationType.INFO,
                category: NotificationCategory.SYSTEM,
                title: 't',
                message: 'm',
                deduplicationKey: 'dk-fresh',
            } as any);

            expect(result).toBe(created);
            expect(repository.create).toHaveBeenCalledTimes(1);
        });
    });

    describe('create — race-condition recovery on unique-constraint error', () => {
        it('recovers from a Postgres 23505 race by re-reading the existing notification', async () => {
            const existing = { id: 'n-existing' };
            const { service, repository } = makeService({
                findByDeduplicationKey: jest
                    .fn()
                    .mockResolvedValueOnce(null) // first lookup: no existing
                    .mockResolvedValueOnce(existing), // post-error refetch
                create: jest.fn().mockRejectedValue({ code: '23505' }),
            });

            const result = await service.create({
                userId: 'u1',
                type: NotificationType.INFO,
                category: NotificationCategory.SYSTEM,
                title: 't',
                message: 'm',
                deduplicationKey: 'dk-race',
            } as any);

            expect(result).toBe(existing);
            expect(repository.findByDeduplicationKey).toHaveBeenCalledTimes(2);
        });

        it('recovers from a MySQL ER_DUP_ENTRY race', async () => {
            const existing = { id: 'n-existing' };
            const { service, repository } = makeService({
                findByDeduplicationKey: jest
                    .fn()
                    .mockResolvedValueOnce(null)
                    .mockResolvedValueOnce(existing),
                create: jest.fn().mockRejectedValue({ code: 'ER_DUP_ENTRY' }),
            });

            const result = await service.create({
                userId: 'u1',
                type: NotificationType.INFO,
                category: NotificationCategory.SYSTEM,
                title: 't',
                message: 'm',
                deduplicationKey: 'dk-race',
            } as any);

            expect(result).toBe(existing);
            expect(repository.findByDeduplicationKey).toHaveBeenCalledTimes(2);
        });

        it('recovers from a SQLite SQLITE_CONSTRAINT race', async () => {
            const existing = { id: 'n-existing' };
            const { service, repository } = makeService({
                findByDeduplicationKey: jest
                    .fn()
                    .mockResolvedValueOnce(null)
                    .mockResolvedValueOnce(existing),
                create: jest.fn().mockRejectedValue({ code: 'SQLITE_CONSTRAINT' }),
            });

            const result = await service.create({
                userId: 'u1',
                type: NotificationType.INFO,
                category: NotificationCategory.SYSTEM,
                title: 't',
                message: 'm',
                deduplicationKey: 'dk-race',
            } as any);

            expect(result).toBe(existing);
            expect(repository.findByDeduplicationKey).toHaveBeenCalledTimes(2);
        });

        it('answers a dismissed notice again on better-sqlite3 instead of failing', async () => {
            const dismissed = { id: 'n-dismissed', isDismissed: true };
            const { service } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(dismissed),
                create: jest.fn().mockRejectedValue({ code: 'SQLITE_CONSTRAINT_UNIQUE' }),
            });

            const result = await service.create({
                userId: 'u1',
                type: NotificationType.INFO,
                category: NotificationCategory.SYSTEM,
                title: 't',
                message: 'm',
                deduplicationKey: 'dk-dismissed',
            } as any);

            expect(result).toBe(dismissed);
        });

        it('rethrows the original error when the post-error refetch returns null', async () => {
            const err = { code: '23505', message: 'duplicate key' };
            const { service } = makeService({
                findByDeduplicationKey: jest
                    .fn()
                    .mockResolvedValueOnce(null)
                    .mockResolvedValueOnce(null),
                create: jest.fn().mockRejectedValue(err),
            });

            await expect(
                service.create({
                    userId: 'u1',
                    type: NotificationType.INFO,
                    category: NotificationCategory.SYSTEM,
                    title: 't',
                    message: 'm',
                    deduplicationKey: 'dk-race',
                } as any),
            ).rejects.toEqual(err);
        });

        it('rethrows non-unique-constraint errors verbatim (no refetch attempted)', async () => {
            const err = new Error('connection refused');
            const findSpy = jest.fn().mockResolvedValueOnce(null);
            const { service } = makeService({
                findByDeduplicationKey: findSpy,
                create: jest.fn().mockRejectedValue(err),
            });

            await expect(
                service.create({
                    userId: 'u1',
                    type: NotificationType.INFO,
                    category: NotificationCategory.SYSTEM,
                    title: 't',
                    message: 'm',
                    deduplicationKey: 'dk-race',
                } as any),
            ).rejects.toBe(err);

            // Only the first pre-create lookup; no post-error refetch.
            expect(findSpy).toHaveBeenCalledTimes(1);
        });

        it('rethrows unique-constraint errors when no dedup key was provided (refetch not possible)', async () => {
            const err = { code: '23505' };
            const { service, repository } = makeService({
                create: jest.fn().mockRejectedValue(err),
            });

            await expect(
                service.create({
                    userId: 'u1',
                    type: NotificationType.INFO,
                    category: NotificationCategory.SYSTEM,
                    title: 't',
                    message: 'm',
                } as any),
            ).rejects.toEqual(err);
            expect(repository.findByDeduplicationKey).not.toHaveBeenCalled();
        });

        it('treats null/undefined errors as non-constraint and rethrows', async () => {
            const { service } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockRejectedValue(null),
            });

            await expect(
                service.create({
                    userId: 'u1',
                    type: NotificationType.INFO,
                    category: NotificationCategory.SYSTEM,
                    title: 't',
                    message: 'm',
                    deduplicationKey: 'dk',
                } as any),
            ).rejects.toBeNull();
        });

        it('treats string errors as non-constraint and rethrows', async () => {
            const { service } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockRejectedValue('boom'),
            });

            await expect(
                service.create({
                    userId: 'u1',
                    type: NotificationType.INFO,
                    category: NotificationCategory.SYSTEM,
                    title: 't',
                    message: 'm',
                    deduplicationKey: 'dk',
                } as any),
            ).rejects.toBe('boom');
        });

        it('treats objects without a `code` property as non-constraint and rethrows', async () => {
            const err = { message: 'oops' };
            const { service } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockRejectedValue(err),
            });

            await expect(
                service.create({
                    userId: 'u1',
                    type: NotificationType.INFO,
                    category: NotificationCategory.SYSTEM,
                    title: 't',
                    message: 'm',
                    deduplicationKey: 'dk',
                } as any),
            ).rejects.toEqual(err);
        });
    });

    describe('getNotifications', () => {
        it('forwards (userId, options) to repository.findByUserId', async () => {
            const out = [{ id: 'a' }];
            const { service, repository } = makeService({
                findByUserId: jest.fn().mockResolvedValue(out),
            });

            const result = await service.getNotifications('u', {
                unreadOnly: true,
                limit: 10,
            } as any);

            expect(result).toBe(out);
            expect(repository.findByUserId).toHaveBeenCalledWith('u', {
                unreadOnly: true,
                limit: 10,
            });
        });

        it('forwards undefined options when caller omits them', async () => {
            const { service, repository } = makeService({
                findByUserId: jest.fn().mockResolvedValue([]),
            });

            await service.getNotifications('u');

            expect(repository.findByUserId).toHaveBeenCalledWith('u', undefined);
        });
    });

    describe('getUnreadCount', () => {
        it('forwards userId to repository.getUnreadCount', async () => {
            const { service, repository } = makeService({
                getUnreadCount: jest.fn().mockResolvedValue(7),
            });

            const result = await service.getUnreadCount('u');

            expect(result).toBe(7);
            expect(repository.getUnreadCount).toHaveBeenCalledWith('u');
        });
    });

    describe('markAsRead', () => {
        it('throws BadRequestException when the notification does not belong to the user', async () => {
            const { service, repository } = makeService({
                findByIdAndUserId: jest.fn().mockResolvedValue(null),
            });

            await expect(service.markAsRead('u', 'n')).rejects.toBeInstanceOf(BadRequestException);
            expect(repository.markAsRead).not.toHaveBeenCalled();
        });

        it('calls repository.markAsRead when the notification belongs to the user', async () => {
            const { service, repository } = makeService({
                findByIdAndUserId: jest.fn().mockResolvedValue({ id: 'n1' }),
                markAsRead: jest.fn().mockResolvedValue(undefined),
            });

            await service.markAsRead('u', 'n1');

            expect(repository.findByIdAndUserId).toHaveBeenCalledWith('n1', 'u');
            expect(repository.markAsRead).toHaveBeenCalledWith('n1');
        });
    });

    describe('markAllAsRead', () => {
        it('forwards userId to repository.markAllAsRead', async () => {
            const { service, repository } = makeService({
                markAllAsRead: jest.fn().mockResolvedValue(undefined),
            });

            await service.markAllAsRead('u');

            expect(repository.markAllAsRead).toHaveBeenCalledWith('u');
        });
    });

    describe('dismiss', () => {
        it('throws BadRequestException when the notification does not belong to the user', async () => {
            const { service, repository } = makeService({
                findByIdAndUserId: jest.fn().mockResolvedValue(null),
            });

            await expect(service.dismiss('u', 'n')).rejects.toBeInstanceOf(BadRequestException);
            expect(repository.dismiss).not.toHaveBeenCalled();
        });

        it('refuses to dismiss a persistent notification with the documented error message', async () => {
            const { service, repository } = makeService({
                findByIdAndUserId: jest.fn().mockResolvedValue({ id: 'n', isPersistent: true }),
            });

            await expect(service.dismiss('u', 'n')).rejects.toThrow(
                'Persistent notifications cannot be dismissed. Please resolve the underlying issue first.',
            );
            expect(repository.dismiss).not.toHaveBeenCalled();
        });

        it('calls repository.dismiss for non-persistent notifications', async () => {
            const { service, repository } = makeService({
                findByIdAndUserId: jest.fn().mockResolvedValue({ id: 'n', isPersistent: false }),
                dismiss: jest.fn().mockResolvedValue(undefined),
            });

            await service.dismiss('u', 'n');

            expect(repository.dismiss).toHaveBeenCalledWith('n');
        });
    });

    describe('getPersistentNotifications', () => {
        it('forwards userId to repository.getPersistentNotifications', async () => {
            const out = [{ id: 'p1' }];
            const { service, repository } = makeService({
                getPersistentNotifications: jest.fn().mockResolvedValue(out),
            });

            const result = await service.getPersistentNotifications('u');

            expect(result).toBe(out);
            expect(repository.getPersistentNotifications).toHaveBeenCalledWith('u');
        });
    });

    describe('clearByDeduplicationKey', () => {
        it('forwards (userId, deduplicationKey) to repository.clearDeduplicationKey', async () => {
            const { service, repository } = makeService({
                clearDeduplicationKey: jest.fn().mockResolvedValue(undefined),
            });

            await service.clearByDeduplicationKey('u', 'dk-x');

            expect(repository.clearDeduplicationKey).toHaveBeenCalledWith('u', 'dk-x');
        });
    });

    describe('notifyAiCreditsDepleted', () => {
        it('emits an ERROR notification that can be put away, with the default message and stable dedup key', async () => {
            const created = { id: 'created' };
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue(created),
            });

            await service.notifyAiCreditsDepleted('u', 'OpenAI');

            expect(repository.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: 'u',
                    type: NotificationType.ERROR,
                    category: NotificationCategory.AI_CREDITS,
                    title: 'AI Credits Depleted',
                    message:
                        'Your OpenAI credits have been exhausted. Please add more credits to continue.',
                    actionUrl: '/settings/plugins/ai-provider',
                    actionLabel: 'Add Credits',
                    deduplicationKey: 'ai_credits_depleted_openai',
                }),
            );
            const written = (repository.create as jest.Mock).mock.calls[0][0];
            expect(written.isPersistent).toBeUndefined();
        });

        it('uses the explicit errorMessage override over the default template', async () => {
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue({ id: 'c' }),
            });

            await service.notifyAiCreditsDepleted('u', 'Anthropic', 'Custom error text');

            expect(repository.create).toHaveBeenCalledWith(
                expect.objectContaining({ message: 'Custom error text' }),
            );
        });

        it('lower-cases the provider in the dedup key', async () => {
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue({ id: 'c' }),
            });

            await service.notifyAiCreditsDepleted('u', 'OpenAI');

            const args = (repository.create as jest.Mock).mock.calls[0][0];
            expect(args.deduplicationKey).toBe('ai_credits_depleted_openai');
        });
    });

    describe('notifyCreditsBalanceExhausted', () => {
        it('leads to the page where credits of the platform are bought', async () => {
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue({ id: 'c' }),
            });

            await service.notifyCreditsBalanceExhausted({
                userId: 'u',
                runId: 'run-1',
                requiredCredits: 40,
                balanceCredits: 0,
            });

            const args = (repository.create as jest.Mock).mock.calls[0][0];
            expect(args.actionUrl).toBe('/settings/billing');
        });
    });

    describe('notifyAiProviderBusy', () => {
        it('writes a notice that can be put away, with a key of its own', async () => {
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue({ id: 'c' }),
            });

            await service.notifyAiProviderBusy('u', 'Anthropic');

            const args = (repository.create as jest.Mock).mock.calls[0][0];
            expect(args.message).toBe(
                'Anthropic limits how often it can be asked. Try again in a few minutes.',
            );
            expect(args.eventKey).toBe('ai_provider_error');
            expect(args.deduplicationKey).toBe('ai_provider_busy_anthropic');
            expect(args.isPersistent).toBeUndefined();
        });
    });

    describe('notifyAiProviderError', () => {
        it('emits a NON-persistent ERROR notification with provider+error in message', async () => {
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue({ id: 'c' }),
            });

            await service.notifyAiProviderError('u', 'Anthropic', 'Bad request');

            const args = (repository.create as jest.Mock).mock.calls[0][0];
            expect(args.title).toBe('AI Provider Error');
            expect(args.message).toBe('Error with Anthropic: Bad request');
            expect(args.actionUrl).toBe('/settings/plugins/ai-provider');
            expect(args.actionLabel).toBe('Check Settings');
            expect(args.deduplicationKey).toBe('ai_provider_error_anthropic');
            // No `isPersistent: true` for this convenience method
            expect(args.isPersistent).toBeUndefined();
        });

        it('redacts credential-shaped tokens from the stored error message', async () => {
            // Security (EW-722 info-leak): AI provider SDK errors can echo back
            // the API key that was used — sanitizeErrorMessage must run
            // redactSecrets before the message is persisted/fanned out.
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue({ id: 'c' }),
            });

            await service.notifyAiProviderError(
                'u',
                'OpenAI',
                'Invalid API key: sk-abc123def456ghi789jkl (401)',
            );

            const args = (repository.create as jest.Mock).mock.calls[0][0];
            expect(args.message).not.toContain('sk-abc123def456ghi789jkl');
            expect(args.message).toContain('[redacted secret]');
        });
    });

    describe('notifyGenerationAccountError', () => {
        it('emits an ERROR notification with workId-stable dedup key + workId/workName metadata', async () => {
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue({ id: 'c' }),
            });

            await service.notifyGenerationAccountError('u', 'work-123', 'Best Tools', 'OOM');

            const args = (repository.create as jest.Mock).mock.calls[0][0];
            expect(args.title).toBe('Generation Failed');
            expect(args.message).toBe('Generation for "Best Tools" failed: OOM');
            expect(args.actionUrl).toBe('/works/work-123');
            expect(args.actionLabel).toBe('View Work');
            expect(args.metadata).toMatchObject({ workId: 'work-123', workName: 'Best Tools' });
            expect(args.deduplicationKey).toBe('generation_error_work-123');
        });
    });

    describe('notifyGenerationFailed', () => {
        type Row = Record<string, any>;

        /** Behaves like the table: one row per person and key, dismissed or not. */
        function makeTable() {
            const rows: Row[] = [];
            const holder = (userId: string, key: string) =>
                rows.find((row) => row.userId === userId && row.deduplicationKey === key) ?? null;
            const repository = makeRepository({
                findByDeduplicationKey: jest.fn(async (userId, key) => holder(userId, key)),
                create: jest.fn(async (dto: Row) => {
                    if (holder(dto.userId, dto.deduplicationKey)) {
                        throw Object.assign(new Error('duplicate'), { code: '23505' });
                    }
                    const row = { id: `n${rows.length + 1}`, isDismissed: false, ...dto };
                    rows.push(row);
                    return row;
                }),
                releaseDeduplicationKey: jest.fn(async (userId, key) => {
                    const row = holder(userId, key);
                    if (row) row.deduplicationKey = null;
                }),
            });
            const emitter = { emit: jest.fn() };
            const service = new NotificationService(repository as any, emitter as any);
            return { rows, emitter, service };
        }

        const failure = { userId: 'u', workId: 'work-123', workName: 'Best <b>Tools</b>' };

        it('names the Work and the next step, and links to the Work', async () => {
            const { rows, emitter, service } = makeTable();

            await service.notifyGenerationFailed(failure);

            expect(rows[0]).toMatchObject({
                eventKey: 'generation_error',
                title: 'Generation Failed',
                message:
                    'The generation for "Best bTools/b" stopped with an error. Open the Work to see what happened and to try again.',
                actionUrl: '/works/work-123',
                deduplicationKey: 'generation_failed_work-123',
            });
            expect(emitter.emit).toHaveBeenCalledWith(
                NOTIFICATION_FANOUT_EVENT,
                expect.objectContaining({ eventKey: 'generation_error', urgent: false }),
            );
        });

        it('says it once while the Work keeps failing, in the app and on the channels', async () => {
            const { rows, emitter, service } = makeTable();

            await service.notifyGenerationFailed(failure);
            await service.notifyGenerationFailed({ ...failure, operation: 'source-sync' });

            expect(rows).toHaveLength(1);
            expect(emitter.emit).toHaveBeenCalledTimes(1);
        });

        it('still names the cause when a notification without one is open, but not the other way round', async () => {
            const { rows, service } = makeTable();
            await service.notifyGenerationFailed(failure);

            await service.notifyGenerationAccountError(
                'u',
                'work-123',
                'Tools',
                'Repository moved',
            );
            rows[0].isDismissed = true;
            await service.notifyGenerationFailed(failure);

            expect(rows.map((row) => row.message)).toEqual([
                expect.stringContaining('stopped with an error'),
                'Generation for "Tools" failed: Repository moved',
            ]);
        });

        it('says it again after the notification was dismissed', async () => {
            const { rows, emitter, service } = makeTable();
            await service.notifyGenerationFailed(failure);
            rows[0].isDismissed = true;

            await service.notifyGenerationFailed(failure);

            expect(rows.map((row) => row.isDismissed)).toEqual([true, false]);
            expect(emitter.emit).toHaveBeenCalledTimes(2);
        });

        it('says it again after a run that worked, and keeps the earlier notification', async () => {
            const { rows, service } = makeTable();
            await service.notifyGenerationFailed(failure);

            await service.settleGenerationFailure('u', 'work-123');
            await service.notifyGenerationFailed({ ...failure, operation: 'import' });

            expect(rows.map((row) => [row.title, row.isDismissed])).toEqual([
                ['Generation Failed', false],
                ['Import Failed', false],
            ]);
        });
    });

    describe('events that are off until the person switches them on', () => {
        function build(isSwitchedOn: jest.Mock) {
            const repository = makeRepository({
                create: jest.fn(async (dto) => ({ id: 'n1', ...dto })),
            });
            const emitter = { emit: jest.fn() };
            const resolver = {
                isSwitchedOn,
                isInAppSelected: jest.fn().mockResolvedValue(true),
            };
            const service = new NotificationService(
                repository as any,
                emitter as any,
                resolver as any,
            );
            return { repository, emitter, service };
        }

        const finishBoth = async (service: NotificationService) => {
            await service.notifyWorkGenerationFinished({
                userId: 'u',
                workId: 'work-1',
                workName: 'Best <b>Tools</b>',
                operation: 'import',
            });
            await service.notifyAgentRunFinished({
                userId: 'u',
                runId: 'run-1',
                agentName: 'Nova',
            });
        };

        it('says nothing, in the app or outside, to a person who did not choose them', async () => {
            const { repository, emitter, service } = build(jest.fn().mockResolvedValue(false));

            await finishBoth(service);

            expect(repository.create).not.toHaveBeenCalled();
            expect(emitter.emit).not.toHaveBeenCalled();
        });

        it('says nothing when the choice cannot be read', async () => {
            const { repository, service } = build(jest.fn().mockRejectedValue(new Error('db')));

            await finishBoth(service);

            expect(repository.create).not.toHaveBeenCalled();
        });

        it('names the Work or the Agent and links to it once they are on', async () => {
            const { repository, emitter, service } = build(jest.fn().mockResolvedValue(true));

            await finishBoth(service);

            expect(repository.create.mock.calls.map(([row]) => row)).toEqual([
                expect.objectContaining({
                    eventKey: 'work_generation_finished',
                    message: 'The import into "Best bTools/b" finished.',
                    actionUrl: '/works/work-1',
                }),
                expect.objectContaining({
                    eventKey: 'agent_run_finished',
                    message: 'Nova finished a run. Open it to see what was done.',
                    actionUrl: '/agents/activity/run-1',
                }),
            ]);
            expect(emitter.emit.mock.calls.map(([, event]) => event.eventKey)).toEqual([
                'work_generation_finished',
                'agent_run_finished',
            ]);
        });
    });

    describe('notifyMissionBlocked', () => {
        it('names the Mission, the cause and the next step', async () => {
            const { service, repository } = makeService({
                create: jest.fn(async (dto) => ({ id: 'n1', ...dto })),
            });
            const mission = { userId: 'u', missionId: 'm-1', missionTitle: 'Grow <b>Tea</b>' };

            await service.notifyMissionBlocked({ ...mission, cause: 'ai_credits' });
            await service.notifyMissionBlocked({ ...mission, cause: 'unknown' });

            expect(repository.create.mock.calls.map(([row]) => row)).toEqual([
                expect.objectContaining({
                    eventKey: 'mission_blocked',
                    message:
                        'The Mission "Grow bTea/b" stopped because the AI provider has no credits left. Nothing more happens until you resume it.',
                    actionUrl: '/missions/m-1',
                }),
                expect.objectContaining({
                    message:
                        'The Mission "Grow bTea/b" stopped because its last run failed. Nothing more happens until you resume it.',
                }),
            ]);
        });
    });

    describe('what an Agent, a Mission and a site tell their owner', () => {
        const build = () => makeService({ create: jest.fn(async (dto) => ({ id: 'n1', ...dto })) });

        it('names the site with its address, once per deployment', async () => {
            const { service, repository } = build();

            await service.notifyWorkPublished({
                userId: 'u',
                workId: 'w-1',
                workName: 'Tea <b>guide</b>',
                deploymentId: 'dep-1',
                url: 'https://tea.example.com',
            });

            expect(repository.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    eventKey: 'work_published',
                    message: '"Tea bguide/b" is live: https://tea.example.com',
                    actionUrl: '/works/w-1/deploy',
                    deduplicationKey: 'work_published_dep-1',
                }),
            );
        });

        it('says who completed the Mission', async () => {
            const { service, repository } = build();

            await service.notifyMissionCompleted({
                userId: 'u',
                missionId: 'm-1',
                missionTitle: 'Grow Tea',
                completedBy: 'Office sync',
            });

            expect(repository.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    eventKey: 'mission_completed',
                    message: 'Office sync completed the Mission "Grow Tea".',
                    actionUrl: '/missions/m-1',
                }),
            );
        });

        it('keeps a Task that waits for review apart from one that is done', async () => {
            const { service, repository } = build();
            const task = { userId: 'u', taskId: 't-1', taskTitle: 'Fix login', runId: 'run-1' };

            await service.notifyAgentTaskCompleted({ ...task, waitsForReview: true });
            await service.notifyAgentTaskCompleted({ ...task, waitsForReview: false });

            expect(repository.create.mock.calls.map(([row]) => row)).toEqual([
                expect.objectContaining({
                    eventKey: 'agent_task_completed',
                    message:
                        'An Agent finished its work on the Task "Fix login". It is ready for your review.',
                    actionUrl: '/tasks/t-1',
                    deduplicationKey: 'agent_task_completed_run-1',
                }),
                expect.objectContaining({
                    message: 'An Agent finished the Task "Fix login".',
                }),
            ]);
        });

        it('answers whether the person sees a new notification about the Task', async () => {
            const { service, repository } = build();
            const isInAppSelected = jest.fn().mockResolvedValue(true);
            Object.assign(service, { subscriptionResolver: { isInAppSelected } });
            const task = {
                userId: 'u',
                taskId: 't-1',
                taskTitle: 'Fix login',
                waitsForReview: true,
                runId: 'run-1',
            };

            await expect(service.notifyAgentTaskCompleted(task)).resolves.toBe(true);

            isInAppSelected.mockResolvedValue(false);
            await expect(service.notifyAgentTaskCompleted(task)).resolves.toBe(false);

            repository.findByDeduplicationKey.mockResolvedValue({ id: 'n0', isDismissed: false });
            await expect(service.notifyAgentTaskCompleted(task)).resolves.toBe(false);
        });

        it('gives the reason a Task failed', async () => {
            const { service, repository } = build();

            await service.notifyAgentTaskFailed({
                userId: 'u',
                taskId: 't-1',
                taskTitle: 'Fix login',
                runId: 'run-1',
                agentName: 'Nova',
                reason: 'budgetUsedUp',
            });

            expect(repository.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    eventKey: 'agent_task_failed',
                    message: 'Nova could not finish the Task "Fix login": its budget is used up.',
                    actionUrl: '/tasks/t-1',
                    deduplicationKey: 'agent_task_failed_run-1',
                }),
            );
        });

        it.each([
            ['ada@example.com', 'An email from ada@example.com arrived for Nova.'],
            [
                'ada.lovelace+news@mail.example.com',
                'An email from ada.lovelace+news@mail.example.com arrived for Nova.',
            ],
            ['Click https://bad.example', 'An email from an unknown sender arrived for Nova.'],
            [
                'https://bad.example/a@b.example',
                'An email from an unknown sender arrived for Nova.',
            ],
        ])('repeats %s only when it is an address', async (from, message) => {
            const { service, repository } = build();

            await service.notifyAgentInboundEmail({
                userId: 'u',
                agentId: 'a-1',
                agentName: 'Nova',
                emailMessageId: 'msg-1',
                from,
            });

            expect(repository.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    eventKey: 'agent_inbound_email_received',
                    message,
                    actionUrl: '/agents/a-1/inbox/msg-1',
                    deduplicationKey: 'agent_inbound_email_msg-1',
                }),
            );
        });

        it('does not tell a run a second time when its Task was told', async () => {
            const { service, repository } = build();
            Object.assign(service, { isSwitchedOn: jest.fn().mockResolvedValue(true) });
            const run = { userId: 'u', runId: 'run-1', agentName: 'Nova' };

            repository.findByDeduplicationKey.mockResolvedValue({ id: 'n0' });
            await service.notifyAgentRunFinished(run);
            expect(repository.findByDeduplicationKey).toHaveBeenCalledWith(
                'u',
                'agent_task_completed_run-1',
            );
            expect(repository.create).not.toHaveBeenCalled();

            repository.findByDeduplicationKey.mockResolvedValue(null);
            await service.notifyAgentRunFinished(run);
            expect(repository.create).toHaveBeenCalledTimes(1);
        });

        it('tells a run when the notification about its Task is hidden', async () => {
            const { service, repository } = build();
            Object.assign(service, { isSwitchedOn: jest.fn().mockResolvedValue(true) });
            repository.findByDeduplicationKey.mockImplementation(async (_userId, key) => {
                const isAboutTheTask = key === 'agent_task_completed_run-1';
                return isAboutTheTask ? { id: 'n0', isSilent: true } : null;
            });

            await service.notifyAgentRunFinished({
                userId: 'u',
                runId: 'run-1',
                agentName: 'Nova',
            });

            expect(repository.create).toHaveBeenCalledWith(
                expect.objectContaining({ eventKey: 'agent_run_finished' }),
            );
        });
    });

    describe('notifyGoalCheckFailing', () => {
        const FAILING = {
            userId: 'u',
            goalId: 'g7',
            goalTitle: 'Orders',
            failures: 3,
            reason: 'goalKeyRefused' as const,
        };

        it('says which Goal it is and why, and opens it', async () => {
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue({ id: 'c' }),
            });

            await service.notifyGoalCheckFailing(FAILING);

            expect(repository.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    eventKey: 'goal_check_failing',
                    message:
                        'The last 3 checks of "Orders" failed. The source refused the key. ' +
                        'The number it shows may be old.',
                    actionUrl: '/goals/g7',
                }),
            );
        });

        it('is told again after an earlier one was put away', async () => {
            const releaseDeduplicationKey = jest.fn();
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue({ id: 'a', isDismissed: true }),
                releaseDeduplicationKey,
                create: jest.fn().mockResolvedValue({ id: 'c' }),
            });

            await service.notifyGoalCheckFailing(FAILING);

            expect(releaseDeduplicationKey).toHaveBeenCalledWith('u', 'goal_check_failing_g7', {
                onlyDismissed: true,
            });
            expect(repository.create).toHaveBeenCalledTimes(1);
        });
    });

    describe('notifySchedulePaused', () => {
        it('emits a WARNING notification routed to the per-work schedule page', async () => {
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue({ id: 'c' }),
            });

            await service.notifySchedulePaused('u', 'w42', 'My Work', 'Quota exhausted');

            const args = (repository.create as jest.Mock).mock.calls[0][0];
            expect(args.type).toBe(NotificationType.WARNING);
            expect(args.category).toBe(NotificationCategory.GENERATION);
            expect(args.title).toBe('Schedule Paused');
            expect(args.message).toBe('Scheduled updates for "My Work" paused: Quota exhausted');
            expect(args.actionUrl).toBe('/works/w42/generator/schedule');
            expect(args.actionLabel).toBe('View Schedule');
            expect(args.metadata).toMatchObject({ workId: 'w42', workName: 'My Work' });
            expect(args.deduplicationKey).toBe('schedule_paused_w42');
        });
    });

    describe('notifyGitAuthExpired', () => {
        it('emits a persistent ERROR notification routed to the Git settings', async () => {
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue({ id: 'c' }),
            });

            await service.notifyGitAuthExpired('u', 'GitHub');

            const args = (repository.create as jest.Mock).mock.calls[0][0];
            expect(args.type).toBe(NotificationType.ERROR);
            expect(args.category).toBe(NotificationCategory.SECURITY);
            expect(args.title).toBe('Git Authentication Expired');
            expect(args.message).toBe('Your GitHub authentication has expired. Please reconnect.');
            expect(args.actionUrl).toBe('/settings/plugins/git-provider');
            expect(args.actionLabel).toBe('Reconnect');
            expect(args.isPersistent).toBe(true);
            expect(args.deduplicationKey).toBe('git_auth_expired_github');
        });

        it('lower-cases the provider segment of the dedup key', async () => {
            const { service, repository } = makeService({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue({ id: 'c' }),
            });

            await service.notifyGitAuthExpired('u', 'GitLab');

            const args = (repository.create as jest.Mock).mock.calls[0][0];
            expect(args.deduplicationKey).toBe('git_auth_expired_gitlab');
        });
    });

    describe('notifySharedViewFirstView', () => {
        function makeSharedViewService() {
            const repository = makeRepository({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue({ id: 'n1' }),
            });
            const emitter = { emit: jest.fn() };
            const service = new NotificationService(repository as any, emitter as any);
            return { service, repository, emitter };
        }

        it('files one informational row and fans out under the registered event key', async () => {
            const { service, repository, emitter } = makeSharedViewService();

            await service.notifySharedViewFirstView({
                userId: 'owner-1',
                sharedViewId: 'view-1',
                rotationCount: 2,
            });

            expect(repository.create).toHaveBeenCalledTimes(1);
            const args = (repository.create as jest.Mock).mock.calls[0][0];
            expect(args.userId).toBe('owner-1');
            expect(args.type).toBe(NotificationType.INFO);
            expect(args.message).toBe('Your shared view was opened for the first time.');
            expect(args.actionUrl).toBe('/settings/sharing');
            expect(args.metadata).toMatchObject({ sharedViewId: 'view-1' });
            expect(args.deduplicationKey).toBe('shared_view_first_view_view-1_2');

            const [eventName, payload] = (emitter.emit as jest.Mock).mock.calls[0];
            expect(eventName).toBe(NOTIFICATION_FANOUT_EVENT);
            expect(payload.eventKey).toBe('shared_view_first_view');
            expect(payload.urgent).toBe(false);
        });

        it('files neither a second row NOR a second fanout when the producer is retried', async () => {
            // The bell row is de-duplicated by key, but the fanout is what
            // reaches email and push: a retry that rings it again mails the
            // owner twice for one opening.
            const { service, repository, emitter } = makeSharedViewService();
            (repository.findByDeduplicationKey as jest.Mock).mockResolvedValueOnce(null);
            await service.notifySharedViewFirstView({
                userId: 'owner-1',
                sharedViewId: 'view-1',
                rotationCount: 0,
            });
            (repository.findByDeduplicationKey as jest.Mock).mockResolvedValue({
                id: 'n1',
                isDismissed: false,
            });
            await service.notifySharedViewFirstView({
                userId: 'owner-1',
                sharedViewId: 'view-1',
                rotationCount: 0,
            });
            expect(repository.create).toHaveBeenCalledTimes(1);
            expect(emitter.emit).toHaveBeenCalledTimes(1);
        });

        it('still fans out once more after the link is regenerated', async () => {
            // A new rotation is a new deduplication key: the owner is told
            // again the first time the NEW link is opened.
            const { service, repository, emitter } = makeSharedViewService();
            await service.notifySharedViewFirstView({
                userId: 'owner-1',
                sharedViewId: 'view-1',
                rotationCount: 0,
            });
            await service.notifySharedViewFirstView({
                userId: 'owner-1',
                sharedViewId: 'view-1',
                rotationCount: 1,
            });
            expect(repository.create).toHaveBeenCalledTimes(2);
            expect(emitter.emit).toHaveBeenCalledTimes(2);
        });

        it('suppresses the fanout when a concurrent producer won the insert race', async () => {
            // Both callers miss the pre-check; the loser's INSERT hits the
            // UNIQUE (userId, deduplicationKey) constraint and re-fetches the
            // winner's row. Only the winner may ring.
            const { service, repository, emitter } = makeSharedViewService();
            (repository.findByDeduplicationKey as jest.Mock)
                .mockResolvedValueOnce(null)
                .mockResolvedValueOnce({ id: 'n1', isDismissed: false });
            (repository.create as jest.Mock).mockRejectedValueOnce(
                Object.assign(new Error('duplicate key'), { code: '23505' }),
            );

            await service.notifySharedViewFirstView({
                userId: 'owner-1',
                sharedViewId: 'view-1',
                rotationCount: 0,
            });

            expect(emitter.emit).not.toHaveBeenCalled();
        });

        it('fans out when a dismissed row re-arms the deduplication slot', async () => {
            // `create()` writes a fresh row once the earlier one was
            // dismissed; that IS a new insert, so the fanout must follow it.
            const { service, repository, emitter } = makeSharedViewService();
            (repository.findByDeduplicationKey as jest.Mock).mockResolvedValue({
                id: 'n1',
                isDismissed: true,
            });

            await service.notifySharedViewFirstView({
                userId: 'owner-1',
                sharedViewId: 'view-1',
                rotationCount: 0,
            });

            expect(repository.create).toHaveBeenCalledTimes(1);
            expect(emitter.emit).toHaveBeenCalledTimes(1);
        });
    });

    describe('notifyInboxItem', () => {
        function makeInboxService() {
            const repository = makeRepository({
                findByDeduplicationKey: jest.fn().mockResolvedValue(null),
                create: jest.fn().mockResolvedValue({ id: 'n1' }),
            });
            const emitter = { emit: jest.fn() };
            const service = new NotificationService(repository as any, emitter as any);
            return { service, repository, emitter };
        }

        it('DEEP-LINKS the bell row and the fanout at the item, not at the inbox root', async () => {
            // `/inbox` alone opens whatever is newest — on a busy inbox the
            // notification about item A lands the human on item B. The page
            // reads `?id=`; this producer is the only thing that writes it.
            const { service, repository, emitter } = makeInboxService();

            await service.notifyInboxItem({
                userId: 'u1',
                itemId: 'item-9',
                kind: 'question',
                title: 'Which database?',
                message: 'Postgres or SQLite?',
            });

            const args = (repository.create as jest.Mock).mock.calls[0][0];
            expect(args.actionUrl).toBe('/inbox?id=item-9');
            expect(args.metadata).toEqual({ inboxItemId: 'item-9', kind: 'question' });
            expect(args.deduplicationKey).toBe('inbox_item_item-9');

            const [eventName, payload] = (emitter.emit as jest.Mock).mock.calls[0];
            expect(eventName).toBe(NOTIFICATION_FANOUT_EVENT);
            expect(payload.actionUrl).toBe('/inbox?id=item-9');
            expect(payload.eventKey).toBe('inbox_question');
        });

        it('rings again for a reminder although the first notification is unread', async () => {
            const { service, repository } = makeInboxService();

            await service.notifyInboxItem({
                userId: 'u1',
                itemId: 'item-9',
                kind: 'approval',
                title: 'Still waiting',
                message: 'Dropped on 2026-03-16.',
                isReminder: true,
            });

            const args = (repository.create as jest.Mock).mock.calls[0][0];
            expect(args.deduplicationKey).toBe('inbox_item_item-9_reminder');
        });

        it('treats a question as urgent and everything else as informational', async () => {
            const urgent = makeInboxService();
            await urgent.service.notifyInboxItem({
                userId: 'u1',
                itemId: 'i1',
                kind: 'question',
                title: 't',
                message: 'm',
            });
            expect((urgent.repository.create as jest.Mock).mock.calls[0][0].type).toBe(
                NotificationType.WARNING,
            );
            expect((urgent.emitter.emit as jest.Mock).mock.calls[0][1].urgent).toBe(true);

            const notice = makeInboxService();
            await notice.service.notifyInboxItem({
                userId: 'u1',
                itemId: 'i2',
                kind: 'notice',
                title: 't',
                message: 'm',
            });
            expect((notice.repository.create as jest.Mock).mock.calls[0][0].type).toBe(
                NotificationType.INFO,
            );
            expect((notice.emitter.emit as jest.Mock).mock.calls[0][1].eventKey).toBe(
                'inbox_notice',
            );
            expect((notice.emitter.emit as jest.Mock).mock.calls[0][1].urgent).toBe(false);
        });

        it('sanitizes the MODEL-authored title before it is stored', async () => {
            const { service, repository } = makeInboxService();

            await service.notifyInboxItem({
                userId: 'u1',
                itemId: 'i1',
                kind: 'question',
                title: '<img src=x onerror=alert(1)>Which one?',
                message: 'm',
            });

            const args = (repository.create as jest.Mock).mock.calls[0][0];
            expect(args.title).not.toContain('<');
            expect(args.title).not.toContain('>');
        });
    });

    describe('cleanup', () => {
        it('runs three deletes (expired / 7-day-dismissed / 30-day-old) and returns counts', async () => {
            const { service, repository } = makeService({
                deleteExpired: jest.fn().mockResolvedValue(5),
                deleteOlderThan: jest.fn(),
            });
            (repository.deleteOlderThan as jest.Mock)
                .mockResolvedValueOnce(3) // 7d dismissed
                .mockResolvedValueOnce(11); // 30d old

            const result = await service.cleanup();

            expect(result).toEqual({ expired: 5, dismissed: 3, old: 11 });
            expect(repository.deleteExpired).toHaveBeenCalledTimes(1);
            expect(repository.deleteOlderThan).toHaveBeenCalledTimes(2);
            expect(repository.deleteOlderThan).toHaveBeenNthCalledWith(1, {
                olderThanDays: 7,
                isDismissed: true,
            });
            expect(repository.deleteOlderThan).toHaveBeenNthCalledWith(2, {
                olderThanDays: 30,
            });
        });

        it('runs the deletes in order: expired, then 7-day-dismissed, then 30-day-old', async () => {
            const order: string[] = [];
            const { service, repository } = makeService({
                deleteExpired: jest.fn().mockImplementation(async () => {
                    order.push('expired');
                    return 0;
                }),
                deleteOlderThan: jest.fn().mockImplementation(async (opts: any) => {
                    order.push(`olderThan-${opts.isDismissed ? 'dismissed-7' : 'all-30'}`);
                    return 0;
                }),
            });

            await service.cleanup();

            expect(order).toEqual(['expired', 'olderThan-dismissed-7', 'olderThan-all-30']);
            expect(repository).toBeDefined();
        });
    });
});
