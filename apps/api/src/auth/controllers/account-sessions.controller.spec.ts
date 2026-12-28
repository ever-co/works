import { NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import type { ActivityLogService } from '@ever-works/agent/activity-log';
import { SessionOnlyGuard } from '../guards/session-only.guard';
import type { AccountSessionsService } from '../services/account-sessions.service';
import type { AuthenticatedUser } from '../types/auth.types';
import { AccountSessionsController } from './account-sessions.controller';

const request = {
    user: { userId: 'tom', authMethod: 'session' } as AuthenticatedUser,
    headers: { authorization: 'Bearer token-of-laptop', 'user-agent': 'Firefox/140.0' },
    ip: '203.0.113.7',
};

function createController() {
    const sessions = {
        list: jest.fn(),
        end: jest.fn().mockResolvedValue(undefined),
        endOthers: jest.fn().mockResolvedValue(3),
    };
    const log = jest.fn().mockResolvedValue(undefined);
    const controller = new AccountSessionsController(
        sessions as unknown as AccountSessionsService,
        { log } as unknown as ActivityLogService,
    );
    return { controller, sessions, log };
}

describe('AccountSessionsController', () => {
    it('answers a signed-in session only, never an API key or an assistant', () => {
        const guards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, AccountSessionsController);

        expect(guards).toContain(SessionOnlyGuard);
    });

    it('signs out one session of the caller and writes it to the activity log', async () => {
        const { controller, sessions, log } = createController();

        await controller.signOut('phone', request);

        expect(sessions.end).toHaveBeenCalledWith('tom', 'phone');
        expect(log).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 'tom', action: 'user.logout_device' }),
        );
    });

    it('logs nothing when the session was not the caller’s', async () => {
        const { controller, sessions, log } = createController();
        sessions.end.mockRejectedValue(new NotFoundException());

        await expect(controller.signOut('of-marie', request)).rejects.toThrow(NotFoundException);

        expect(log).not.toHaveBeenCalled();
    });

    it('signs out the other sessions with the bearer that names this one', async () => {
        const { controller, sessions, log } = createController();

        await expect(controller.signOutOthers(request)).resolves.toEqual({ ended: 3 });

        const [userId, headers] = sessions.endOthers.mock.calls[0];
        expect(userId).toBe('tom');
        expect(headers.get('authorization')).toBe('Bearer token-of-laptop');
        expect(log).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 'tom', action: 'user.logout_others' }),
        );
    });
});
