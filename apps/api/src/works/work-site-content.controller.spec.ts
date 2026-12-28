import 'reflect-metadata';

jest.mock('@ever-works/agent/services', () => ({ WorkSiteContentService: class {} }));
jest.mock('@ever-works/agent/activity-log', () => ({ ActivityLogService: class {} }));
jest.mock('@ever-works/agent/entities', () => ({
    ActivityActionType: { SETTINGS_UPDATED: 'settings_updated' },
    ActivityStatus: { COMPLETED: 'completed' },
}));
jest.mock('../auth', () => ({
    AuthSessionGuard: class {},
    CurrentUser: () => () => undefined,
}));

import { DataRepositoryChangedEvent } from '../data-sync/data-repository-changed.event';
import { WorkSiteContentController } from './work-site-content.controller';

const WORK = '11111111-1111-4111-8111-111111111111';
const BODY = { content: {} as never, version: 'a'.repeat(64) };

function saved(overrides: Record<string, unknown>, response: Record<string, unknown> = {}) {
    return {
        response: { status: 'success', changed: true, pullRequest: null, ...response },
        changedParts: ['hero'],
        commit: 'sha-1',
        ...overrides,
    };
}

describe('WorkSiteContentController', () => {
    const siteContent = { getSiteContent: jest.fn(), saveSiteContent: jest.fn() };
    const activityLog = { log: jest.fn(async () => undefined) };
    const events = { emit: jest.fn() };
    const controller = new WorkSiteContentController(
        siteContent as never,
        activityLog as never,
        events as never,
    );
    const save = () => controller.save({ userId: 'ben' } as never, WORK, BODY);

    beforeEach(() => jest.clearAllMocks());

    it('has a live site rebuilt from the saved copy without waiting for a webhook', async () => {
        siteContent.saveSiteContent.mockResolvedValue(saved({}));

        await save();

        expect(events.emit).toHaveBeenCalledWith(
            DataRepositoryChangedEvent.EVENT_NAME,
            new DataRepositoryChangedEvent(WORK, 'sha-1'),
        );
        expect(activityLog.log).toHaveBeenCalledWith(
            expect.objectContaining({
                workId: WORK,
                details: { parts: ['hero'], pullRequestUrl: null },
            }),
        );
    });

    it('rebuilds nothing for a proposed change, and names the pull request in the activity', async () => {
        const pullRequest = { number: 7, url: 'https://git.example.com/pull/7', branch: 'b' };
        siteContent.saveSiteContent.mockResolvedValue(saved({ commit: null }, { pullRequest }));

        await save();

        expect(events.emit).not.toHaveBeenCalled();
        expect(activityLog.log).toHaveBeenCalledWith(
            expect.objectContaining({
                summary: 'Proposed a home page change in pull request #7',
            }),
        );
    });

    it('writes no activity when the copy says what it said before', async () => {
        siteContent.saveSiteContent.mockResolvedValue(
            saved({ commit: null, changedParts: [] }, { changed: false }),
        );
        await save();
        expect(events.emit).not.toHaveBeenCalled();
        expect(activityLog.log).not.toHaveBeenCalled();
    });
});
