import { createHmac } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { WebhookDeliveryService } from '@ever-works/agent/onboarding';
import { OnboardingTerminalService } from './onboarding-terminal.service';
import { WebhookSecretService } from '../webhooks/webhook-secret.service';

jest.mock('@ever-works/agent/database', () => ({}));
jest.mock('@ever-works/agent/entities', () => ({
    OnboardingRequest: class OnboardingRequest {},
    WebhookSubscription: class WebhookSubscription {},
}));

describe('OnboardingTerminalService', () => {
    let warnSpy: jest.SpyInstance;

    beforeEach(() => {
        warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    });

    afterEach(() => {
        warnSpy.mockRestore();
    });

    const baseInput = {
        onboardingId: 'ob-1',
        workId: 'w-1',
        status: 'deployed' as const,
        subdomain: 'mydir.ever.works',
        deploymentUrl: 'https://mydir.ever.works',
    };

    const create = (
        overrides: {
            onboardingRow?: Partial<{
                id: string;
                webhookUrl: string | null;
                accountId: string | null;
                repoUrlCanonical: string;
                webhookSecretEncrypted: string | null;
            }>;
            deliveryResult?: { ok: boolean; status?: number };
            subscriptions?: Array<{ id: string; url: string; secretEncrypted: string }>;
            stateMarker?: { write: jest.Mock };
            gitFacade?: { getAccessToken: jest.Mock };
            webhookSecrets?: WebhookSecretService;
        } = {},
    ) => {
        const onboardingRepo = {
            findById: jest
                .fn()
                .mockResolvedValue(
                    overrides.onboardingRow === undefined
                        ? { id: 'ob-1', webhookUrl: 'https://hooks.example.com/p', accountId: null }
                        : overrides.onboardingRow,
                ),
        };
        const webhookSubs = {
            listActiveForWork: jest.fn().mockResolvedValue(overrides.subscriptions ?? []),
            markSuccess: jest.fn().mockResolvedValue(undefined),
            incrementFailure: jest.fn().mockResolvedValue(1),
            markFailed: jest.fn().mockResolvedValue(undefined),
        };
        const delivery = {
            deliver: jest
                .fn()
                .mockResolvedValue(
                    overrides.deliveryResult ?? { ok: true, status: 202, deliveryId: 'd-1' },
                ),
        };
        const svc = new OnboardingTerminalService(
            onboardingRepo as any,
            webhookSubs as any,
            delivery as any,
            (overrides.stateMarker ?? null) as any,
            (overrides.gitFacade ?? null) as any,
            overrides.webhookSecrets ?? null,
        );
        return { svc, onboardingRepo, webhookSubs, delivery };
    };

    it('returns markerWritten=false and no webhook when no row exists', async () => {
        const { svc, onboardingRepo, delivery } = create({ onboardingRow: null as any });
        const result = await svc.notify(baseInput);
        expect(onboardingRepo.findById).toHaveBeenCalledWith('ob-1');
        expect(delivery.deliver).not.toHaveBeenCalled();
        expect(result.markerWritten).toBe(false);
    });

    it('delivers a webhook for the per-request hook URL', async () => {
        const { svc, delivery } = create();
        const result = await svc.notify(baseInput);
        expect(delivery.deliver).toHaveBeenCalledTimes(1);
        const arg = delivery.deliver.mock.calls[0][0];
        expect(arg.url).toBe('https://hooks.example.com/p');
        expect(arg.event).toBe('onboarding.terminal');
        expect(arg.payload.status).toBe('deployed');
        expect(arg.payload.workId).toBe('w-1');
        expect(result.webhook?.ok).toBe(true);
    });

    it('sends the body the webhook contract describes, under the delivery id it carries', async () => {
        const stateMarker = { write: jest.fn().mockResolvedValue(undefined) };
        const gitFacade = { getAccessToken: jest.fn().mockResolvedValue('registrant-token') };
        const { svc, delivery } = create({
            onboardingRow: {
                id: 'ob-1',
                webhookUrl: 'https://hooks.example.com/p',
                accountId: 'acc-1',
                repoUrlCanonical: 'https://github.com/octocat/awesome-mcp',
            },
            stateMarker,
            gitFacade,
        });

        await svc.notify(baseInput);

        const arg = delivery.deliver.mock.calls[0][0];
        expect(arg.payload).toEqual({
            event: 'onboarding.terminal',
            deliveryId: expect.any(String),
            occurredAt: expect.any(String),
            onboardingId: 'ob-1',
            workId: 'w-1',
            status: 'deployed',
            subdomain: 'mydir.ever.works',
            deploymentUrl: 'https://mydir.ever.works',
            failureCode: undefined,
            failureMessage: undefined,
            updatedAt: arg.payload.occurredAt,
        });
        expect(arg.deliveryId).toBe(arg.payload.deliveryId);
        const marker = stateMarker.write.mock.calls[0][0].state;
        expect(marker).not.toHaveProperty('event');
        expect(marker).not.toHaveProperty('onboardingId');
        expect(marker.deliveryId).toBe(arg.payload.deliveryId);
    });

    it('marks subscriptions success when delivery is 2xx', async () => {
        const { svc, webhookSubs, delivery } = create({
            onboardingRow: {
                id: 'ob-1',
                webhookUrl: null,
                accountId: 'acc-1',
            },
            subscriptions: [
                { id: 'sub-1', url: 'https://hooks.example.com/x', secretEncrypted: 's1' },
                { id: 'sub-2', url: 'https://hooks.example.com/y', secretEncrypted: 's2' },
            ],
            deliveryResult: { ok: true, status: 200 },
        });

        await svc.notify(baseInput, { includeSubscriptions: true });
        expect(delivery.deliver).toHaveBeenCalledTimes(2);
        expect(webhookSubs.markSuccess).toHaveBeenCalledTimes(2);
        expect(webhookSubs.markSuccess.mock.calls.map((c) => c[0])).toEqual(['sub-1', 'sub-2']);
    });

    it('sends nothing to the subscriptions when the option is left out', async () => {
        const { svc, webhookSubs, delivery } = create({
            onboardingRow: {
                id: 'ob-1',
                webhookUrl: 'https://hooks.example.com/p',
                accountId: 'acc-1',
            },
            subscriptions: [
                { id: 'sub-1', url: 'https://hooks.example.com/x', secretEncrypted: 's1' },
            ],
        });

        await svc.notify(baseInput);

        expect(webhookSubs.listActiveForWork).not.toHaveBeenCalled();
        expect(delivery.deliver).toHaveBeenCalledTimes(1);
        expect(delivery.deliver.mock.calls[0][0].url).toBe('https://hooks.example.com/p');
    });

    it('skips the subscriptions when asked to, and still delivers the per-request hook', async () => {
        const { svc, webhookSubs, delivery } = create({
            onboardingRow: {
                id: 'ob-1',
                webhookUrl: 'https://hooks.example.com/p',
                accountId: 'acc-1',
            },
            subscriptions: [
                { id: 'sub-1', url: 'https://hooks.example.com/x', secretEncrypted: 's1' },
            ],
        });

        await svc.notify(baseInput, { includeSubscriptions: false });

        expect(webhookSubs.listActiveForWork).not.toHaveBeenCalled();
        expect(delivery.deliver).toHaveBeenCalledTimes(1);
        expect(delivery.deliver.mock.calls[0][0].url).toBe('https://hooks.example.com/p');
    });

    it('increments failure counter and marks failed at 6 consecutive failures', async () => {
        const { svc, webhookSubs } = create({
            onboardingRow: { id: 'ob-1', webhookUrl: null, accountId: 'acc-1' },
            subscriptions: [{ id: 'sub-1', url: 'https://h.ex/x', secretEncrypted: 's' }],
            deliveryResult: { ok: false, status: 502 },
        });
        webhookSubs.incrementFailure.mockResolvedValueOnce(6);

        await svc.notify(baseInput, { includeSubscriptions: true });
        expect(webhookSubs.incrementFailure).toHaveBeenCalledWith('sub-1');
        expect(webhookSubs.markFailed).toHaveBeenCalledWith('sub-1');
    });

    describe('registration secret', () => {
        const ORIGINAL_KEY = process.env.PLATFORM_ENCRYPTION_KEY;
        const ORIGINAL_FALLBACK = process.env.WEBHOOK_FALLBACK_SECRET;
        const hookUrl = 'https://hooks.example.com/p';

        afterEach(() => {
            restoreEnv('PLATFORM_ENCRYPTION_KEY', ORIGINAL_KEY);
            restoreEnv('WEBHOOK_FALLBACK_SECRET', ORIGINAL_FALLBACK);
        });

        const issueSecret = () => {
            process.env.PLATFORM_ENCRYPTION_KEY = 'ab'.repeat(32);
            const webhookSecrets = new WebhookSecretService();
            return { webhookSecrets, issued: webhookSecrets.generateSecret() };
        };

        it('signs the webhook with the secret issued at registration', async () => {
            const { webhookSecrets, issued } = issueSecret();
            const { svc, delivery } = create({
                onboardingRow: {
                    id: 'ob-1',
                    webhookUrl: hookUrl,
                    accountId: null,
                    webhookSecretEncrypted: issued.encrypted,
                },
                webhookSecrets,
            });

            await svc.notify(baseInput);

            expect(delivery.deliver.mock.calls[0][0].secret).toBe(issued.raw);
        });

        it('sends a webhook the agent verifies with the secret it was given', async () => {
            const { webhookSecrets, issued } = issueSecret();
            const sent: Array<{ body: string; headers: Record<string, string> }> = [];
            const httpClient = {
                post: jest.fn(async (args: { body: string; headers: Record<string, string> }) => {
                    sent.push(args);
                    return { status: 202 };
                }),
            };
            const onboardingRepo = {
                findById: jest.fn().mockResolvedValue({
                    id: 'ob-1',
                    webhookUrl: hookUrl,
                    accountId: null,
                    webhookSecretEncrypted: issued.encrypted,
                }),
            };
            const svc = new OnboardingTerminalService(
                onboardingRepo as any,
                {} as any,
                new WebhookDeliveryService(httpClient),
                null,
                null,
                webhookSecrets,
            );

            const result = await svc.notify(baseInput);

            const [request] = sent;
            const expected = `sha256=${createHmac('sha256', issued.raw).update(request.body).digest('hex')}`;
            expect(result.webhook?.ok).toBe(true);
            expect(request.headers['X-Hub-Signature-256']).toBe(expected);
        });

        it('keeps the server fallback secret for a registration made without one', async () => {
            process.env.WEBHOOK_FALLBACK_SECRET = 'f'.repeat(40);
            const { svc, delivery } = create({
                onboardingRow: { id: 'ob-1', webhookUrl: hookUrl, accountId: null },
                webhookSecrets: new WebhookSecretService(),
            });

            await svc.notify(baseInput);

            expect(delivery.deliver.mock.calls[0][0].secret).toBe('f'.repeat(40));
        });

        it('skips the webhook, and still writes the marker, when the stored secret cannot be read', async () => {
            delete process.env.PLATFORM_ENCRYPTION_KEY;
            const stateMarker = { write: jest.fn().mockResolvedValue(undefined) };
            const gitFacade = { getAccessToken: jest.fn().mockResolvedValue('registrant-token') };
            const { svc, delivery } = create({
                onboardingRow: {
                    id: 'ob-1',
                    webhookUrl: hookUrl,
                    accountId: 'acc-1',
                    repoUrlCanonical: 'https://github.com/octocat/awesome-mcp',
                    webhookSecretEncrypted: 'enc::v1::c3RvcmVkLWJ5LWFub3RoZXIta2V5',
                },
                webhookSecrets: new WebhookSecretService(),
                stateMarker,
                gitFacade,
            });

            const result = await svc.notify(baseInput);

            expect(delivery.deliver).not.toHaveBeenCalled();
            expect(result.webhook).toBeUndefined();
            expect(result.markerWritten).toBe(true);
            expect(warnSpy).toHaveBeenCalledWith(
                expect.stringContaining('onboarding.terminal.webhook_failed id=ob-1'),
            );
        });
    });

    describe('state marker', () => {
        const registeredRow = {
            id: 'ob-1',
            webhookUrl: null,
            accountId: 'acc-1',
            repoUrlCanonical: 'https://github.com/octocat/awesome-mcp',
        };

        it('writes the marker to the registered repository with the registering account credential', async () => {
            const stateMarker = { write: jest.fn().mockResolvedValue(undefined) };
            const gitFacade = { getAccessToken: jest.fn().mockResolvedValue('gh-token') };
            const { svc } = create({ onboardingRow: registeredRow, stateMarker, gitFacade });

            const result = await svc.notify(baseInput);

            expect(gitFacade.getAccessToken).toHaveBeenCalledWith({
                providerId: 'github',
                userId: 'acc-1',
            });
            expect(stateMarker.write).toHaveBeenCalledWith({
                repoUrl: 'https://github.com/octocat/awesome-mcp',
                token: 'gh-token',
                state: expect.objectContaining({
                    status: 'deployed',
                    workId: 'w-1',
                    subdomain: 'mydir.ever.works',
                    deploymentUrl: 'https://mydir.ever.works',
                }),
            });
            expect(result.markerWritten).toBe(true);
        });

        it('skips the marker when the registering account has no GitHub credential', async () => {
            const stateMarker = { write: jest.fn().mockResolvedValue(undefined) };
            const gitFacade = { getAccessToken: jest.fn().mockResolvedValue(null) };
            const { svc } = create({ onboardingRow: registeredRow, stateMarker, gitFacade });

            const result = await svc.notify(baseInput);

            expect(stateMarker.write).not.toHaveBeenCalled();
            expect(result.markerWritten).toBe(false);
        });

        it('skips the marker when no account registered the Work', async () => {
            const stateMarker = { write: jest.fn().mockResolvedValue(undefined) };
            const gitFacade = { getAccessToken: jest.fn().mockResolvedValue('gh-token') };
            const { svc } = create({
                onboardingRow: { ...registeredRow, accountId: null },
                stateMarker,
                gitFacade,
            });

            const result = await svc.notify(baseInput);

            expect(gitFacade.getAccessToken).not.toHaveBeenCalled();
            expect(stateMarker.write).not.toHaveBeenCalled();
            expect(result.markerWritten).toBe(false);
        });

        it('reports the marker unwritten, without throwing, when the credential lookup fails', async () => {
            const stateMarker = { write: jest.fn().mockResolvedValue(undefined) };
            const gitFacade = {
                getAccessToken: jest.fn().mockRejectedValue(new Error('credential store down')),
            };
            const { svc } = create({ onboardingRow: registeredRow, stateMarker, gitFacade });

            const result = await svc.notify(baseInput);

            expect(stateMarker.write).not.toHaveBeenCalled();
            expect(result.markerWritten).toBe(false);
        });

        it('reports the marker unwritten, without throwing, when the write fails', async () => {
            const stateMarker = { write: jest.fn().mockRejectedValue(new Error('push rejected')) };
            const gitFacade = { getAccessToken: jest.fn().mockResolvedValue('gh-token') };
            const { svc } = create({
                onboardingRow: { ...registeredRow, webhookUrl: 'https://hooks.example.com/p' },
                stateMarker,
                gitFacade,
            });

            const result = await svc.notify(baseInput);

            expect(result.markerWritten).toBe(false);
            expect(result.webhook?.ok).toBe(true);
        });
    });

    it('still writes the marker when the webhook cannot be signed', async () => {
        const savedEnv = process.env.NODE_ENV;
        const savedSecret = process.env.WEBHOOK_FALLBACK_SECRET;
        process.env.NODE_ENV = 'production';
        delete process.env.WEBHOOK_FALLBACK_SECRET;
        try {
            const stateMarker = { write: jest.fn().mockResolvedValue(undefined) };
            const gitFacade = { getAccessToken: jest.fn().mockResolvedValue('gh-token') };
            const { svc, delivery } = create({
                onboardingRow: {
                    id: 'ob-1',
                    webhookUrl: 'https://hooks.example.com/p',
                    accountId: 'acc-1',
                    repoUrlCanonical: 'https://github.com/octocat/awesome-mcp',
                },
                stateMarker,
                gitFacade,
            });

            const result = await svc.notify(baseInput);

            expect(delivery.deliver).not.toHaveBeenCalled();
            expect(result.webhook).toBeUndefined();
            expect(result.markerWritten).toBe(true);
        } finally {
            restoreEnv('NODE_ENV', savedEnv);
            restoreEnv('WEBHOOK_FALLBACK_SECRET', savedSecret);
        }
    });

    it('passes failure metadata into the payload', async () => {
        const { svc, delivery } = create();
        await svc.notify({
            ...baseInput,
            status: 'failed',
            failureCode: 'manifest_invalid',
            failureMessage: 'spec.domain invalid',
        });
        const arg = delivery.deliver.mock.calls[0][0];
        expect(arg.payload.status).toBe('failed');
        expect(arg.payload.failureCode).toBe('manifest_invalid');
        expect(arg.payload.failureMessage).toBe('spec.domain invalid');
    });
});

function restoreEnv(name: string, value: string | undefined): void {
    if (value === undefined) {
        delete process.env[name];
        return;
    }
    process.env[name] = value;
}
