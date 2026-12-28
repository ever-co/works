jest.mock('@ever-works/agent/services', () => ({
    WorkflowsService: class WorkflowsService {},
    WorkflowRunsService: class WorkflowRunsService {},
}));
jest.mock('@ever-works/agent/entities', () => ({
    WorkflowStatus: { DRAFT: 'draft', ACTIVE: 'active', ARCHIVED: 'archived' },
}));
jest.mock('../auth', () => ({
    AuthSessionGuard: class AuthSessionGuard {
        canActivate(context: ExecutionContext) {
            context.switchToHttp().getRequest().user = { userId: 'user-1' };
            return true;
        }
    },
    CurrentUser: jest.requireActual('../auth/decorators/user.decorator').CurrentUser,
}));

import 'reflect-metadata';
import {
    ConflictException,
    NotFoundException,
    type ExecutionContext,
    type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { WorkflowRunsService, WorkflowsService } from '@ever-works/agent/services';
import { WorkflowsController } from './workflows.controller';

const WORKFLOW_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_WORKFLOW_ID = '22222222-2222-4222-8222-222222222222';
const RUN_ID = '33333333-3333-4333-8333-333333333333';

/** The Stop route and `activeRun` over real HTTP; both services are stand-ins with their own specs. */
describe('WorkflowsController', () => {
    let app: INestApplication;
    const workflows = { list: jest.fn(), get: jest.fn() };
    const runs = { cancel: jest.fn(), findActiveRuns: jest.fn() };

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            controllers: [WorkflowsController],
            providers: [
                { provide: WorkflowsService, useValue: workflows },
                { provide: WorkflowRunsService, useValue: runs },
            ],
        }).compile();
        app = moduleRef.createNestApplication();
        await app.init();
    });

    beforeEach(() => jest.resetAllMocks());

    afterAll(() => app.close());

    const stop = (runId: string) =>
        request(app.getHttpServer()).post(`/api/workflows/runs/${runId}/cancel`);

    describe('POST /api/workflows/runs/:runId/cancel', () => {
        it('stops the run for the person who is signed in and answers with it', async () => {
            runs.cancel.mockResolvedValue({ id: RUN_ID, status: 'cancelled', stepCount: 3 });

            const response = await stop(RUN_ID).expect(200);

            expect(runs.cancel).toHaveBeenCalledWith('user-1', RUN_ID);
            expect(response.body).toEqual({ id: RUN_ID, status: 'cancelled', stepCount: 3 });
        });

        it('passes on 404 for a foreign run and 409 for one that already ended', async () => {
            runs.cancel.mockRejectedValueOnce(new NotFoundException());
            await stop(RUN_ID).expect(404);

            runs.cancel.mockRejectedValueOnce(new ConflictException());
            await stop(RUN_ID).expect(409);
        });

        it('refuses an id that is not a run id before anything is asked', async () => {
            await stop('not-a-run').expect(400);
            expect(runs.cancel).not.toHaveBeenCalled();
        });
    });

    describe('activeRun', () => {
        const activeRun = { id: RUN_ID, status: 'running', stepCount: 3 };

        beforeEach(() => {
            runs.findActiveRuns.mockResolvedValue(new Map([[WORKFLOW_ID, activeRun]]));
        });

        it('is on every workflow of the list, asked once for the whole page', async () => {
            workflows.list.mockResolvedValue({
                items: [{ id: WORKFLOW_ID, name: 'Digest' }, { id: OTHER_WORKFLOW_ID }],
                total: 7,
            });

            const response = await request(app.getHttpServer()).get('/api/workflows').expect(200);

            expect(response.body).toEqual({
                items: [
                    { id: WORKFLOW_ID, name: 'Digest', activeRun },
                    { id: OTHER_WORKFLOW_ID, activeRun: null },
                ],
                total: 7,
            });
            expect(runs.findActiveRuns).toHaveBeenCalledTimes(1);
            expect(runs.findActiveRuns).toHaveBeenCalledWith('user-1', [
                WORKFLOW_ID,
                OTHER_WORKFLOW_ID,
            ]);
        });

        it('is on a single workflow', async () => {
            workflows.get.mockResolvedValue({ id: WORKFLOW_ID, name: 'Digest' });

            const response = await request(app.getHttpServer())
                .get(`/api/workflows/${WORKFLOW_ID}`)
                .expect(200);

            expect(response.body).toEqual({ id: WORKFLOW_ID, name: 'Digest', activeRun });
        });
    });
});
