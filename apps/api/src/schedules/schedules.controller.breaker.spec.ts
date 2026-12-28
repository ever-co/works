import 'reflect-metadata';

jest.mock('../scope', () => ({ ScopeContextService: class {} }));
jest.mock('@ever-works/agent/schedules', () => ({
    SchedulesService: class {},
    ScheduleBreakerService: class {},
    ScheduleControlService: class {},
    ScheduleOccurrenceService: class {},
    SCHEDULE_PAUSE_ALL_WORD: 'PAUSE',
}));

import { ServiceUnavailableException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ACCOUNT_REQUIRED_ROUTES } from '../auth/account-required/account-required-routes';
import { DisableAllSchedulesDto } from './dto/schedules-page-query.dto';
import { SchedulesController } from './schedules.controller';

const NORA = '55555555-5555-4555-8555-555555555555';
const BATCH = '66666666-6666-4666-8666-666666666666';
const SCOPE = { tenantId: null, organizationId: '22222222-2222-4222-8222-222222222222' };
const CONTEXT = { userId: 'user-1', ...SCOPE };
const auth = { userId: 'user-1' } as never;

function build(breaker?: Record<string, jest.Mock>) {
    return new SchedulesController(
        {} as never,
        { getScope: () => SCOPE, getOrganizationId: () => SCOPE.organizationId } as never,
        undefined,
        undefined,
        breaker as never,
    );
}

const errorsOf = (body: object) => validateSync(plainToInstance(DisableAllSchedulesDto, body));

describe('SchedulesController: pause everything and undo', () => {
    it('acts for the signed-in person in the active workspace only', async () => {
        const breaker = { pauseAll: jest.fn().mockResolvedValue({ pausedCount: 3 }) };
        const body = { scope: 'workspace', confirm: 'PAUSE', agentId: NORA } as const;

        await build(breaker).disableAll(auth, body);

        // An agent named beside the workspace does not narrow it silently.
        const confirmed = { confirm: 'PAUSE' };
        expect(breaker.pauseAll).toHaveBeenCalledWith(CONTEXT, { scope: 'workspace' }, confirmed);
    });

    it('hands the preview and the undo to the service', async () => {
        const breaker = {
            preview: jest.fn().mockResolvedValue({ count: 2 }),
            latest: jest.fn().mockResolvedValue(null),
            undo: jest.fn().mockResolvedValue({ restored: 2 }),
        };
        const controller = build(breaker);

        await controller.previewDisableAll(auth, { scope: 'agent', agentId: NORA });
        expect(breaker.preview).toHaveBeenCalledWith(CONTEXT, { scope: 'agent', agentId: NORA });
        await expect(controller.latestBulkPause(auth)).resolves.toEqual({ batch: null });
        await controller.undoBulkPause(auth, BATCH);
        expect(breaker.undo).toHaveBeenCalledWith(CONTEXT, BATCH);
    });

    it('asks for the agent in the scope agent, and for a known scope', () => {
        expect(errorsOf({ scope: 'workspace', confirm: 'PAUSE' })).toHaveLength(0);
        expect(errorsOf({ scope: 'agent', agentId: NORA })).toHaveLength(0);
        expect(errorsOf({ scope: 'agent' })).toHaveLength(1);
        expect(errorsOf({ scope: 'everybody' })).toHaveLength(1);
    });

    it('asks a temporary account to sign up before many schedules run again', () => {
        const path = `/api/schedules/bulk/${BATCH}/undo`;
        const route = ACCOUNT_REQUIRED_ROUTES.find((row) => row.path.test(path));
        expect(route).toMatchObject({ method: 'POST', action: 'schedule' });
        const pausing = ACCOUNT_REQUIRED_ROUTES.some((row) =>
            row.path.test('/api/schedules/disable-all'),
        );
        expect(pausing).toBe(false);
    });

    it('answers 503 when the service is not wired', async () => {
        await expect(build().latestBulkPause(auth)).rejects.toThrow(ServiceUnavailableException);
    });
});
