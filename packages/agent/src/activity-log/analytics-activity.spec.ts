import type { ActivityLog } from '../entities/activity-log.entity';
import { ActivityActionType, ActivityStatus } from '../entities/activity-log.types';
import { analyticsActivityOf } from './analytics-activity';

const TASK_ID = '11111111-1111-4111-8111-111111111111';

function row(actionType: ActivityActionType, details: Record<string, unknown>): ActivityLog {
    return {
        id: 'al-1',
        userId: 'user-1',
        actionType,
        action: actionType,
        status: ActivityStatus.COMPLETED,
        summary: `Task ${TASK_ID} — ${actionType}`,
        details,
        createdAt: new Date('2026-12-23T18:00:00Z'),
    } as ActivityLog;
}

describe('analyticsActivityOf', () => {
    it('leaves out the title the app keeps on a moved Task', () => {
        const moved = row(ActivityActionType.TASK_TRANSITIONED, {
            from: 'todo',
            to: 'in_progress',
            title: 'Write the launch notes',
            resourceType: 'task',
            resourceId: TASK_ID,
        });

        const event = analyticsActivityOf(moved);

        expect(event.details).toEqual({
            from: 'todo',
            to: 'in_progress',
            resourceType: 'task',
            resourceId: TASK_ID,
        });
        expect(moved.details?.title).toBe('Write the launch notes');
    });

    it('leaves out the title on the rows of a recurring Task and of a Task made from a template', () => {
        const fired = row(ActivityActionType.TASK_RECURRENCE_FIRED, {
            instanceSlug: 'T-42',
            title: 'Quality loop',
            resourceType: 'task',
            resourceId: TASK_ID,
        });
        const fromTemplate = row(ActivityActionType.TASK_CREATED, {
            templateSlug: 'flow',
            title: 'Ship feature X',
            resourceType: 'task',
            resourceId: TASK_ID,
        });

        expect(analyticsActivityOf(fired).details).not.toHaveProperty('title');
        expect(analyticsActivityOf(fromTemplate).details).not.toHaveProperty('title');
    });

    it('sends a created Task and a rename as before', () => {
        const created = row(ActivityActionType.TASK_CREATED, {
            slug: 'T-7',
            title: 'Write the launch notes',
            resourceType: 'task',
            resourceId: TASK_ID,
        });
        const renamed = row(ActivityActionType.TASK_UPDATED, {
            title: { before: 'Launch notes', after: 'Write the launch notes' },
            resourceType: 'task',
            resourceId: TASK_ID,
        });

        expect(analyticsActivityOf(created)).toBe(created);
        expect(analyticsActivityOf(renamed)).toBe(renamed);
    });

    it('leaves out the title the app keeps on a knowledge document row', () => {
        const archived = row(ActivityActionType.KB_DOCUMENT_ARCHIVED, {
            documentId: 'doc-1',
            workId: 'work-1',
            organizationId: null,
            title: 'Refund policy',
            folderId: null,
        });
        const filed = row(ActivityActionType.KB_DOCUMENT_FILED, {
            documentId: 'doc-2',
            title: 'Voice guide',
            path: 'guides/voice',
        });

        expect(analyticsActivityOf(archived).details).toEqual({
            documentId: 'doc-1',
            workId: 'work-1',
            organizationId: null,
            folderId: null,
        });
        expect(analyticsActivityOf(filed).details).not.toHaveProperty('title');
        expect(archived.details?.title).toBe('Refund policy');
    });

    it('sends a knowledge row without a title as it is', () => {
        const uploaded = row(ActivityActionType.KB_UPLOAD_CREATED, {
            uploadId: 'up-1',
            originalFilename: 'notes.pdf',
        });

        expect(analyticsActivityOf(uploaded)).toBe(uploaded);
    });

    it('sends the rows of other records as they are', () => {
        const mission = row(ActivityActionType.MISSION_CREATED, {
            title: 'Grow the newsletter',
            resourceType: 'mission',
            resourceId: TASK_ID,
        });
        const noDetails = row(ActivityActionType.SETTINGS_UPDATED, {});
        noDetails.details = undefined;

        expect(analyticsActivityOf(mission)).toBe(mission);
        expect(analyticsActivityOf(noDetails)).toBe(noDetails);
    });
});
