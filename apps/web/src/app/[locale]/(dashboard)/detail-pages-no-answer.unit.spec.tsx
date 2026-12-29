import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ServerApi from '@/lib/api/server-api';

/**
 * The page of one record says "Page not found" only when the API said that there is none. When the
 * read failed the record may well be there, so the error page offers to try again.
 */

const PAGE_NOT_FOUND = new Error('page not found');

const { serverFetch } = vi.hoisted(() => ({ serverFetch: vi.fn() }));

vi.mock('next/navigation', () => ({
    notFound: () => {
        throw PAGE_NOT_FOUND;
    },
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('next-intl/server', () => ({
    getTranslations: async () => (key: string) => key,
}));
vi.mock('@/lib/api/server-api', async (importOriginal) => ({
    ...(await importOriginal<typeof ServerApi>()),
    serverFetch,
}));
vi.mock('@/app/actions/dashboard/works', () => ({ getWorks: async () => ({ works: [] }) }));
vi.mock('@/app/actions/dashboard/site-content', () => ({ loadSiteContent: async () => null }));
vi.mock('@/components/missions', () => ({ MissionDetailClient: () => null }));
vi.mock('@/components/goals', () => ({ GoalDetailClient: () => null }));
vi.mock('@/components/skills/SkillDetailClient', () => ({ SkillDetailClient: () => null }));
vi.mock('@/components/meetings', () => ({ MeetingDetailClient: () => null }));
vi.mock('@/components/agents', () => ({ AgentDetailTabs: () => null }));
vi.mock('@/components/agents/MessageDetail', () => ({ MessageDetail: () => null }));
vi.mock('@/components/agents/SessionDetailClient', () => ({ SessionDetailClient: () => null }));
vi.mock('@/components/runs/RunReceiptView', () => ({ RunReceiptView: () => null }));
vi.mock('@/components/tasks/TriggerDetailClient', () => ({ TriggerDetailClient: () => null }));
vi.mock('@/components/teams/TeamDetailClient', () => ({ TeamDetailClient: () => null }));
vi.mock('@/components/teams/TeamSettingsClient', () => ({ TeamSettingsClient: () => null }));
vi.mock('@/components/works/detail/home-page/HomePageEditor', () => ({
    HomePageEditor: () => null,
}));

import { ApiResponseError } from '@/lib/api/server-api';
import AgentLayout, { generateMetadata as agentTitle } from './agents/[id]/layout';
import AgentInboxMessagePage from './agents/[id]/inbox/[messageId]/page';
import AgentSessionDetailPage from './agents/activity/[runId]/page';
import GoalDetailPage, { generateMetadata as goalTitle } from './goals/[id]/page';
import MeetingDetailPage, { generateMetadata as meetingTitle } from './meetings/[id]/page';
import MissionDetailPage, { generateMetadata as missionTitle } from './missions/[id]/page';
import SkillDetailPage, { generateMetadata as skillTitle } from './skills/[id]/page';
import TaskTriggerDetailPage from './tasks/triggers/[id]/page';
import TeamDetailPage from './teams/[id]/page';
import TeamSettingsPage from './teams/[id]/settings/page';
import WorkHomePagePage from './works/[id]/home-page/page';

const params = Promise.resolve({
    id: 'record-1',
    messageId: 'message-1',
    runId: 'run-1',
    locale: 'en',
});

const PAGES: [string, () => Promise<unknown>][] = [
    ['a Mission', () => MissionDetailPage({ params })],
    ['a Goal', () => GoalDetailPage({ params })],
    ['a Skill', () => SkillDetailPage({ params })],
    ['a meeting', () => MeetingDetailPage({ params })],
    ['an Agent', () => AgentLayout({ params, children: null })],
    ['a mail of an Agent', () => AgentInboxMessagePage({ params })],
    ['a run', () => AgentSessionDetailPage({ params })],
    ['a trigger', () => TaskTriggerDetailPage({ params })],
    ['a team', () => TeamDetailPage({ params })],
    ['the settings of a team', () => TeamSettingsPage({ params })],
    ['the home page of a Work', () => WorkHomePagePage({ params })],
];

const TITLES: [string, () => Promise<unknown>][] = [
    ['a Mission', () => missionTitle({ params })],
    ['a Goal', () => goalTitle({ params })],
    ['a Skill', () => skillTitle({ params })],
    ['a meeting', () => meetingTitle({ params })],
    ['an Agent', () => agentTitle({ params })],
];

describe('the page of one record', () => {
    beforeEach(() => {
        serverFetch.mockReset();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it.each(PAGES)('goes to the error page when the API fails: %s', async (_name, open) => {
        const failure = new ApiResponseError('unavailable', 503);
        serverFetch.mockRejectedValue(failure);

        await expect(open()).rejects.toBe(failure);
    });

    it.each(PAGES)('shows "Page not found" when there is none: %s', async (_name, open) => {
        serverFetch.mockRejectedValue(new ApiResponseError('not found', 404));

        await expect(open()).rejects.toBe(PAGE_NOT_FOUND);
    });

    it.each(TITLES)('keeps a general title when the API fails: %s', async (_name, title) => {
        serverFetch.mockRejectedValue(new ApiResponseError('unavailable', 503));

        await expect(title()).resolves.toEqual({ title: expect.any(String) });
    });

    it('goes to the error page when only the read of the team fails', async () => {
        serverFetch.mockImplementation(async (endpoint: string) => {
            if (endpoint === '/organizations') return [{ id: 'org-1' }];
            throw new ApiResponseError('unavailable', 503);
        });

        await expect(TeamDetailPage({ params })).rejects.toMatchObject({ statusCode: 503 });
    });
});
