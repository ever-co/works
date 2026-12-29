import {
    BadRequestException,
    ConflictException,
    NotFoundException,
    UnauthorizedException,
} from '@nestjs/common';

// The controller is constructed directly with mocks below; stub the
// heavy import-graph modules so loading the controller doesn't pull the
// real auth → agent/database chain (which uses the agent-internal
// `@src/config` alias the api jest config can't resolve) or the Composio
// SDK. Mirrors the mocking strategy in composio.service.spec.ts.
jest.mock('../composio/composio.service', () => ({ ComposioService: class {} }));
jest.mock('@ever-works/agent/ingest', () => ({ EventIngestService: class {} }));
jest.mock('../../auth', () => ({
    AuthSessionGuard: class {},
    CurrentUser: () => () => undefined,
}));
jest.mock('@src/auth/decorators/public.decorator', () => ({ Public: () => () => undefined }));

import { ComposioTriggersController } from './composio-triggers.controller';
import type { ComposioTriggersService } from './composio-triggers.service';
import type { ComposioService } from '../composio/composio.service';
import type { EventIngestService } from '@ever-works/agent/ingest';
import type { AuthenticatedUser } from '@src/auth/types/auth.types';

const auth = { userId: 'user-1' } as AuthenticatedUser;

describe('ComposioTriggersController', () => {
    let triggers: jest.Mocked<
        Pick<
            ComposioTriggersService,
            'assertEventIsFree' | 'create' | 'remove' | 'findByComposioTriggerId' | 'recordDelivery'
        >
    >;
    let composio: jest.Mocked<
        Pick<
            ComposioService,
            'createTrigger' | 'deleteTrigger' | 'verifyWebhook' | 'listTriggerTypes'
        >
    >;
    let eventIngest: jest.Mocked<Pick<EventIngestService, 'ingest'>>;
    let controller: ComposioTriggersController;

    beforeEach(() => {
        triggers = {
            assertEventIsFree: jest.fn().mockResolvedValue(undefined),
            create: jest.fn(),
            remove: jest.fn(),
            findByComposioTriggerId: jest.fn(),
            recordDelivery: jest.fn().mockResolvedValue(undefined),
        } as never;
        composio = {
            createTrigger: jest.fn(),
            deleteTrigger: jest.fn().mockResolvedValue(true),
            verifyWebhook: jest.fn(),
            listTriggerTypes: jest.fn(),
        } as never;
        eventIngest = {
            ingest: jest
                .fn()
                .mockResolvedValue({ inserted: 1, duplicates: 0, rejected: 0, filtered: 0 }),
        };
        controller = new ComposioTriggersController(
            triggers as unknown as ComposioTriggersService,
            composio as unknown as ComposioService,
            eventIngest as unknown as EventIngestService,
        );
    });

    describe('create', () => {
        it('enables the trigger upstream then persists the row keyed by the real tg_* id', async () => {
            composio.createTrigger.mockResolvedValue({ triggerId: 'tg_real_1' });
            triggers.create.mockResolvedValue({
                id: 'sub-1',
                toolkitSlug: 'GMAIL',
                triggerSlug: 'GMAIL_NEW_EMAIL',
                composioTriggerId: 'tg_real_1',
                composioConnectedAccountId: 'ca_1',
                enabled: true,
                deliveriesReceived: 0,
                deliveriesRejected: 0,
                lastFiredAt: null,
                createdAt: new Date('2026-05-29T00:00:00Z'),
            } as never);

            const dto = await controller.create(auth, {
                toolkitSlug: 'GMAIL',
                triggerSlug: 'GMAIL_NEW_EMAIL',
                composioConnectedAccountId: 'ca_1',
            } as never);

            expect(composio.createTrigger).toHaveBeenCalledWith('user-1', {
                triggerSlug: 'GMAIL_NEW_EMAIL',
                connectedAccountId: 'ca_1',
                config: undefined,
            });
            expect(triggers.create).toHaveBeenCalledWith('user-1', 'tg_real_1', expect.any(Object));
            expect(dto.composioTriggerId).toBe('tg_real_1');
            // The vestigial per-subscription secret is never surfaced.
            expect((dto as unknown as Record<string, unknown>).webhookSecret).toBeUndefined();
        });
    });

    describe('create, when the event already has a trigger', () => {
        it('says so before anything is enabled on Composio', async () => {
            triggers.assertEventIsFree.mockRejectedValue(new ConflictException());

            await expect(
                controller.create(auth, {
                    toolkitSlug: 'GMAIL',
                    triggerSlug: 'GMAIL_NEW_EMAIL',
                    composioConnectedAccountId: 'ca_1',
                }),
            ).rejects.toBeInstanceOf(ConflictException);
            expect(composio.createTrigger).not.toHaveBeenCalled();
        });
    });

    describe('create, when the row cannot be saved', () => {
        const body = {
            toolkitSlug: 'GMAIL',
            triggerSlug: 'GMAIL_NEW_EMAIL',
            composioConnectedAccountId: 'ca_1',
        };
        const failure = new Error('not saved');

        beforeEach(() => {
            composio.createTrigger.mockResolvedValue({ triggerId: 'tg_new' });
            triggers.create.mockRejectedValue(failure);
            triggers.findByComposioTriggerId.mockResolvedValue(null);
        });

        it('takes the trigger away from Composio again', async () => {
            await expect(controller.create(auth, body)).rejects.toBe(failure);

            expect(composio.deleteTrigger).toHaveBeenCalledWith('user-1', 'tg_new');
        });

        it('answers the second of two requests at once that the event has a trigger', async () => {
            triggers.assertEventIsFree
                .mockResolvedValueOnce(undefined)
                .mockRejectedValueOnce(new ConflictException());

            await expect(controller.create(auth, body)).rejects.toBeInstanceOf(ConflictException);

            expect(composio.deleteTrigger).toHaveBeenCalledWith('user-1', 'tg_new');
        });

        it('leaves the trigger alone that the other request has saved', async () => {
            triggers.findByComposioTriggerId.mockResolvedValue({ id: 'sub-1' } as never);

            await expect(controller.create(auth, body)).rejects.toBe(failure);

            expect(composio.deleteTrigger).not.toHaveBeenCalled();
        });
    });

    describe('trigger types', () => {
        it('lists the events of the toolkit with the fields they need', async () => {
            composio.listTriggerTypes.mockResolvedValue([
                {
                    slug: 'SLACK_RECEIVE_MESSAGE',
                    name: 'New message',
                    description: 'When a message is posted',
                    requiresWebhookEndpointSetup: true,
                    config: {
                        properties: { channel: { type: 'string' } },
                        required: ['channel'],
                    },
                },
                { slug: 'SLACK_CHANNEL_CREATED' },
            ]);

            const { items } = await controller.listTypes(auth, ' slack ');

            expect(composio.listTriggerTypes).toHaveBeenCalledWith('user-1', 'slack');
            expect(items).toEqual([
                {
                    slug: 'SLACK_RECEIVE_MESSAGE',
                    name: 'New message',
                    description: 'When a message is posted',
                    needsWebhookSetup: true,
                    fields: [{ name: 'channel', label: 'channel', kind: 'text', required: true }],
                },
                {
                    slug: 'SLACK_CHANNEL_CREATED',
                    name: 'SLACK_CHANNEL_CREATED',
                    needsWebhookSetup: false,
                    fields: [],
                },
            ]);
        });

        it('asks for the toolkit when none is named', async () => {
            await expect(controller.listTypes(auth, undefined)).rejects.toBeInstanceOf(
                BadRequestException,
            );
            expect(composio.listTriggerTypes).not.toHaveBeenCalled();
        });
    });

    describe('remove', () => {
        it('removes locally then tears the trigger down upstream', async () => {
            triggers.remove.mockResolvedValue('tg_real_1');
            await controller.remove(auth, 'sub-1');
            expect(triggers.remove).toHaveBeenCalledWith('user-1', 'sub-1');
            expect(composio.deleteTrigger).toHaveBeenCalledWith('user-1', 'tg_real_1');
        });
    });

    describe('webhook', () => {
        const v3Body = { type: 'gmail.new_email', metadata: { trigger_id: 'tg_real_1' } };
        const headers = {
            'webhook-id': 'wh_1',
            'webhook-signature': 'v1,sig',
            'webhook-timestamp': '1700000000',
        };

        const subscription = {
            id: 'sub-1',
            userId: 'owner-7',
            toolkitSlug: 'GMAIL',
            triggerSlug: 'GMAIL_NEW_GMAIL_MESSAGE',
            composioTriggerId: 'tg_real_1',
            composioConnectedAccountId: 'ca_1',
        };

        it('400s when the trigger id is missing from the payload', async () => {
            await expect(
                controller.webhook({ rawBody: '{}' }, {} as never, headers),
            ).rejects.toBeInstanceOf(BadRequestException);
        });

        it('404s for an unknown trigger', async () => {
            triggers.findByComposioTriggerId.mockResolvedValue(null);
            await expect(
                controller.webhook({ rawBody: JSON.stringify(v3Body) }, v3Body as never, headers),
            ).rejects.toBeInstanceOf(NotFoundException);
        });

        it('verifies via the owning user, records accepted, and returns ok', async () => {
            triggers.findByComposioTriggerId.mockResolvedValue(subscription as never);
            composio.verifyWebhook.mockResolvedValue({ version: 'V3', payload: {} });

            const result = await controller.webhook(
                { rawBody: JSON.stringify(v3Body) },
                v3Body as never,
                headers,
            );

            expect(triggers.findByComposioTriggerId).toHaveBeenCalledWith('tg_real_1');
            expect(composio.verifyWebhook).toHaveBeenCalledWith('owner-7', {
                id: 'wh_1',
                rawBody: JSON.stringify(v3Body),
                signature: 'v1,sig',
                timestamp: '1700000000',
            });
            expect(triggers.recordDelivery).toHaveBeenCalledWith('sub-1', 'accepted');
            expect(result).toEqual({ ok: true });
        });

        it('hands the verified e-mail to the owner of the trigger as an event', async () => {
            triggers.findByComposioTriggerId.mockResolvedValue(subscription as never);
            composio.verifyWebhook.mockResolvedValue({
                version: 'V3',
                payload: { userId: 'somebody-else', payload: { subject: 'Offer', id: '18f0' } },
            });
            const body = { ...v3Body, timestamp: '2026-12-28T09:00:00.000Z' };

            await controller.webhook({ rawBody: JSON.stringify(body) }, body as never, headers);

            expect(eventIngest.ingest).toHaveBeenCalledTimes(1);
            expect(eventIngest.ingest).toHaveBeenCalledWith('owner-7', [
                expect.objectContaining({
                    source: 'composio',
                    sourceEventId: 'wh_1',
                    kind: 'composio.gmail_new_gmail_message',
                    occurredAt: '2026-12-28T09:00:00.000Z',
                    subject: { type: 'gmail', externalId: '18f0', title: 'Offer' },
                }),
            ]);
        });

        it('fails when the event cannot be saved, so that it is delivered again', async () => {
            triggers.findByComposioTriggerId.mockResolvedValue(subscription as never);
            composio.verifyWebhook.mockResolvedValue({ version: 'V3', payload: {} });
            eventIngest.ingest.mockRejectedValue(new Error('no database'));

            await expect(
                controller.webhook({ rawBody: JSON.stringify(v3Body) }, v3Body as never, headers),
            ).rejects.toThrow('no database');
            expect(triggers.recordDelivery).not.toHaveBeenCalled();
        });

        it('records rejected and rethrows when verification fails', async () => {
            triggers.findByComposioTriggerId.mockResolvedValue({
                id: 'sub-1',
                userId: 'owner-7',
            } as never);
            composio.verifyWebhook.mockRejectedValue(new UnauthorizedException('bad sig'));

            await expect(
                controller.webhook({ rawBody: JSON.stringify(v3Body) }, v3Body as never, headers),
            ).rejects.toBeInstanceOf(UnauthorizedException);
            expect(triggers.recordDelivery).toHaveBeenCalledWith('sub-1', 'rejected');
            expect(eventIngest.ingest).not.toHaveBeenCalled();
        });
    });
});
