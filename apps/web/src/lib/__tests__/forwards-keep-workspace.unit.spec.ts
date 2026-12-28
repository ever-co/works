import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Pages that only send the visitor on to another page. Marie bookmarks `/org/acme/runs`: the
 * activity has to open in Acme too, and `/runs` keeps opening the one of the personal workspace.
 */
const { redirect, workspace } = vi.hoisted(() => ({
    redirect: vi.fn(),
    workspace: { current: 'personal' },
}));

vi.mock('next/headers', () => ({
    headers: async () => new Headers({ 'x-ever-workspace': workspace.current }),
}));
vi.mock('next/navigation', () => ({ redirect: (href: string) => redirect(href) }));
vi.mock('@/i18n/navigation', () => ({
    redirect: ({ href }: { href: string }) => redirect(href),
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'en' }));

import AgentSessionPage from '@/app/[locale]/(dashboard)/agents/sessions/[runId]/page';
import AgentSessionsPage from '@/app/[locale]/(dashboard)/agents/sessions/page';
import MeetingsPage from '@/app/[locale]/(dashboard)/meetings/page';
import ProfilePage from '@/app/[locale]/(dashboard)/profile/page';
import RunsPage from '@/app/[locale]/(dashboard)/runs/page';
import SchedulesPage from '@/app/[locale]/(dashboard)/schedules/page';
import SkillsPage from '@/app/[locale]/(dashboard)/skills/page';
import WorkMembersPage from '@/app/[locale]/(dashboard)/works/[id]/members/page';

const query = (params: Record<string, string>) => ({ searchParams: Promise.resolve(params) });

const FORWARDS = [
    {
        page: '/runs',
        open: () => RunsPage(query({ g: 'month', status: 'failed' })),
        target: '/activity?view=runs&g=month&status=failed',
    },
    {
        page: '/runs from a row of the spending table',
        open: () => RunsPage(query({ g: 'day', days: '30', tool: 'search.query' })),
        target: '/activity?view=runs&g=day&days=30&tool=search.query',
    },
    {
        page: '/schedules',
        open: () => SchedulesPage(query({ status: 'active' })),
        target: '/activity?view=schedules&status=active',
    },
    {
        page: '/skills',
        open: () => SkillsPage(query({ section: 'custom' })),
        target: '/agents/skills?section=custom',
    },
    { page: '/meetings', open: () => MeetingsPage(query({})), target: '/memory#meetings' },
    { page: '/profile', open: () => ProfilePage(), target: '/settings' },
    { page: '/agents/sessions', open: () => AgentSessionsPage(), target: '/agents/activity' },
    {
        page: '/agents/sessions/<run>',
        open: () => AgentSessionPage({ params: Promise.resolve({ runId: 'run-1' }) }),
        target: '/agents/activity/run-1',
    },
    {
        page: '/works/<id>/members',
        open: () => WorkMembersPage({ params: Promise.resolve({ id: 'w1' }) }),
        target: '/works/w1/settings/members',
    },
];

describe('pages that send the visitor on', () => {
    beforeEach(() => redirect.mockClear());

    it.each(FORWARDS)('$page stays in the Organization', async ({ open, target }) => {
        workspace.current = 'org:acme';

        await open();

        expect(redirect).toHaveBeenCalledExactlyOnceWith(`/org/acme${target}`);
    });

    it.each(FORWARDS)('$page stays in the personal workspace', async ({ open, target }) => {
        workspace.current = 'personal';

        await open();

        expect(redirect).toHaveBeenCalledExactlyOnceWith(target);
    });
});
