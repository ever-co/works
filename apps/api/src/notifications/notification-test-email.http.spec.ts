jest.mock('../auth', () => {
    const { createParamDecorator } = jest.requireActual('@nestjs/common');
    return {
        CurrentUser: createParamDecorator(
            (_data: unknown, context: ExecutionContext) => context.switchToHttp().getRequest().user,
        ),
        AuthSessionGuard: class AuthSessionGuard {
            canActivate(): boolean {
                return true;
            }
        },
    };
});
jest.mock('./notification-matrix.service', () => ({ NotificationMatrixService: class {} }));
jest.mock('./notification-preferences.service', () => ({
    NotificationPreferencesService: class {},
}));
jest.mock('./notification-email-sender.service', () => ({
    NotificationEmailSenderService: class {},
}));

import {
    Injectable,
    Logger,
    type CanActivate,
    type ExecutionContext,
    type INestApplication,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import * as request from 'supertest';
import { throttlerConfig } from '../config/throttler.config';
import { UserAwareThrottlerGuard } from '../config/user-aware-throttler.guard';
import { NotificationEmailSenderService } from './notification-email-sender.service';
import { NotificationMatrixController } from './notification-matrix.controller';
import { NotificationMatrixService } from './notification-matrix.service';
import { NotificationPreferencesService } from './notification-preferences.service';

@Injectable()
class SignedInAs implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
        const req = context.switchToHttp().getRequest();
        req.user = { userId: req.headers['x-user'] };
        return true;
    }
}

describe('POST /api/notifications/test-email', () => {
    const sendTest = jest.fn();
    let app: INestApplication;

    const send = (user: string) =>
        request(app.getHttpServer()).post('/api/notifications/test-email').set('x-user', user);

    beforeAll(async () => {
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        sendTest.mockResolvedValue({ status: 'sent', address: 'lea@example.com', error: null });
        const moduleRef = await Test.createTestingModule({
            imports: [ThrottlerModule.forRoot(throttlerConfig)],
            controllers: [NotificationMatrixController],
            providers: [
                { provide: NotificationMatrixService, useValue: {} },
                { provide: NotificationPreferencesService, useValue: {} },
                { provide: NotificationEmailSenderService, useValue: { sendTest } },
                { provide: APP_GUARD, useClass: SignedInAs },
                { provide: APP_GUARD, useClass: UserAwareThrottlerGuard },
            ],
        }).compile();
        app = moduleRef.createNestApplication();
        await app.listen(0, '127.0.0.1');
    });

    afterAll(async () => {
        await app?.close();
        jest.restoreAllMocks();
    });

    it('refuses the fourth email within ten minutes and says when to try again, for that person only', async () => {
        for (let sent = 0; sent < 3; sent += 1) {
            await send('lea').expect(200);
        }

        const refused = await send('lea').expect(429);
        expect(refused.body.code).toBe('too_many_test_emails');
        expect(refused.body.retryAfterSeconds).toBeGreaterThan(9 * 60);
        expect(refused.body.retryAfterSeconds).toBeLessThanOrEqual(10 * 60);
        expect(sendTest).toHaveBeenCalledTimes(3);

        await send('omar').expect(200);
    });
});
