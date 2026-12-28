// Stub the agent subpaths + auth barrel so their transitive
// `@ever-works/agent/database` → `database.config.ts` (which imports the
// api-only `@src/config` alias) is never pulled into this controller test.
jest.mock('@ever-works/agent/facades', () => ({
    NotificationChannelFacadeService: class NotificationChannelFacadeService {},
}));
jest.mock('@ever-works/agent/database', () => ({}));
jest.mock('../auth', () => ({
    CurrentUser: () => () => undefined,
    Public: () => () => undefined,
    AuthSessionGuard: class AuthSessionGuard {},
}));

import { Test, TestingModule } from '@nestjs/testing';
import { NotificationChannelsController } from './notification-channels.controller';
import { NotificationChannelsService } from './notification-channels.service';
import { AuthSessionGuard } from '../auth';
import type { AuthenticatedUser } from '@src/auth/types/auth.types';

/**
 * EW-673 / T12 — NotificationChannelsController wiring smoke tests.
 */
describe('NotificationChannelsController', () => {
    let controller: NotificationChannelsController;
    let service: jest.Mocked<NotificationChannelsService>;

    beforeEach(async () => {
        service = {
            list: jest.fn().mockResolvedValue([]),
            listWithPaused: jest.fn().mockResolvedValue([{ id: 'ch-paused' }]),
            listDeliveries: jest.fn().mockResolvedValue([{ id: 'attempt-1' }]),
            create: jest.fn().mockResolvedValue({ id: 'ch-1' }),
            update: jest.fn().mockResolvedValue({ id: 'ch-1' }),
            remove: jest.fn().mockResolvedValue(undefined),
            sendTest: jest.fn().mockResolvedValue({ status: 'delivered' }),
        } as unknown as jest.Mocked<NotificationChannelsService>;
        const moduleRef: TestingModule = await Test.createTestingModule({
            controllers: [NotificationChannelsController],
            providers: [{ provide: NotificationChannelsService, useValue: service }],
        })
            .overrideGuard(AuthSessionGuard)
            .useValue({ canActivate: () => true })
            .compile();
        controller = moduleRef.get(NotificationChannelsController);
    });

    it('list delegates to the service', async () => {
        await controller.list({ userId: 'user-1' } as any);
        expect(service.list).toHaveBeenCalledWith('user-1');
        expect(service.listWithPaused).not.toHaveBeenCalled();
    });

    it('list adds the paused channels only when it is asked for them', async () => {
        const auth = { userId: 'user-1' } as AuthenticatedUser;

        await expect(controller.list(auth, 'true')).resolves.toEqual({
            channels: [{ id: 'ch-paused' }],
        });
        await expect(controller.list(auth, 'yes')).resolves.toEqual({ channels: [] });
        expect(service.listWithPaused).toHaveBeenCalledWith('user-1');
    });

    it('listDeliveries delegates to the service', async () => {
        const auth = { userId: 'user-1' } as AuthenticatedUser;

        await expect(controller.listDeliveries(auth, 'ch-1')).resolves.toEqual({
            deliveries: [{ id: 'attempt-1' }],
        });
        expect(service.listDeliveries).toHaveBeenCalledWith('user-1', 'ch-1');
    });

    it('sendTest delegates to the service', async () => {
        await controller.sendTest({ userId: 'user-1' } as any, 'ch-1');
        expect(service.sendTest).toHaveBeenCalledWith('user-1', 'ch-1');
    });
});
