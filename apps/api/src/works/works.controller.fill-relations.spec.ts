// `POST /api/works/:id/fill-relations` through the REAL route handler: how the body becomes the
// items the fill reads, what the caller gets back, and the 503 when the server has no fill
// service. The service is a double here; its own spec (`item-relations-fill.service.spec.ts`)
// covers the access checks, the run and what it commits.
//
// The agent runtime tree is mocked at module scope, as in the other WorksController specs, so
// importing the controller does not pull in the agent's DI graph. The ONE function this route
// needs from the items-generator barrel is the real one, loaded from its own module.
jest.mock('@ever-works/agent/dto', () => ({}));
jest.mock('@ever-works/agent/items-generator', () => ({
    toRelationsFillSelection: jest.requireActual(
        '../../../../packages/agent/src/items-generator/dto/fill-item-relations.dto',
    ).toRelationsFillSelection,
}));
jest.mock('@ever-works/agent/services', () => ({}));
jest.mock('@ever-works/agent/comparison-generator', () => ({}));
jest.mock('@ever-works/agent/template-catalog', () => ({}));
jest.mock('@ever-works/agent/generators', () => ({
    getDefaultWebsiteTemplateId: jest.fn(() => 'default-template'),
}));
jest.mock('@ever-works/agent/community-pr', () => ({}));
jest.mock('@ever-works/agent/database', () => ({}));
jest.mock('@ever-works/agent/cache', () => ({
    CACHE_MANAGER: 'CACHE_MANAGER',
}));
jest.mock('@ever-works/agent/entities', () => ({
    ActivityActionType: { ITEM_UPDATED: 'ITEM_UPDATED' },
    ActivityStatus: { COMPLETED: 'COMPLETED' },
    WorkScheduleStatus: { ACTIVE: 'ACTIVE' },
}));
jest.mock('@ever-works/agent/subscriptions', () => ({}));
jest.mock('@ever-works/agent/activity-log', () => ({}));
jest.mock('../auth', () => ({
    AuthService: class {},
    AuthSessionGuard: class {},
    CurrentUser: () => () => undefined,
}));

import 'reflect-metadata';
import {
    ConflictException,
    HttpStatus,
    RequestMethod,
    ServiceUnavailableException,
} from '@nestjs/common';
import { HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { WorksController } from './works.controller';
import type { AuthenticatedUser } from '../auth/types/auth.types';

const WORK_ID = 'work-1';
const auth: AuthenticatedUser = { userId: 'editor-1' } as AuthenticatedUser;
const editor = { id: 'editor-1', username: 'editor' };

type WorksControllerConstructor = new (...args: unknown[]) => WorksController;

function build(opts: { relationsFill?: { start: jest.Mock } | null } = {}) {
    const authService = { getUser: jest.fn().mockResolvedValue(editor) };
    const relationsFill =
        opts.relationsFill === null
            ? undefined
            : (opts.relationsFill ?? {
                  start: jest.fn().mockResolvedValue({
                      status: 'started',
                      message: 'Filling item relations.',
                  }),
              });
    // Positional construction, as every WorksController spec does: only the slots this route
    // reads are real doubles; `installClaims` and `sourceRefresh` (the two slots before) stay
    // unbound.
    const slots: unknown[] = new Array(28).fill({});
    slots[5] = authService;
    const Controller = WorksController as unknown as WorksControllerConstructor;
    const controller = new Controller(...slots, undefined, undefined, relationsFill);
    return { controller, authService, relationsFill };
}

describe('POST /api/works/:id/fill-relations', () => {
    it('is a POST on works/:id/fill-relations that answers 202 Accepted', () => {
        const handler = WorksController.prototype.fillItemRelations;
        expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('works/:id/fill-relations');
        expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.POST);
        expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(HttpStatus.ACCEPTED);
    });

    it('starts the fill for the signed-in user, reading only items with no relations by default', async () => {
        const { controller, authService, relationsFill } = build();

        const response = await controller.fillItemRelations(auth, WORK_ID, {});

        expect(authService.getUser).toHaveBeenCalledWith('editor-1');
        expect(relationsFill.start).toHaveBeenCalledWith(WORK_ID, editor, {
            itemSlugs: undefined,
            mode: 'missing',
            limit: undefined,
        });
        expect(response).toEqual({ status: 'started', message: 'Filling item relations.' });
    });

    it('passes the items, the mode and the limit the body names', async () => {
        const { controller, relationsFill } = build();

        await controller.fillItemRelations(auth, WORK_ID, {
            item_slugs: ['flowpilot', 'taskloom'],
            mode: 'all',
            limit: 10,
        });

        expect(relationsFill.start).toHaveBeenCalledWith(WORK_ID, editor, {
            itemSlugs: ['flowpilot', 'taskloom'],
            mode: 'all',
            limit: 10,
        });
    });

    it("lets the service's refusal reach the caller", async () => {
        const refusal = new ConflictException('Item relations are already being filled.');
        const { controller } = build({
            relationsFill: { start: jest.fn().mockRejectedValue(refusal) },
        });

        await expect(controller.fillItemRelations(auth, WORK_ID, {})).rejects.toBe(refusal);
    });

    it('answers 503 when the server has no relations fill', async () => {
        const { controller, authService } = build({ relationsFill: null });

        await expect(controller.fillItemRelations(auth, WORK_ID, {})).rejects.toBeInstanceOf(
            ServiceUnavailableException,
        );
        expect(authService.getUser).not.toHaveBeenCalled();
    });
});
