import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type { AppRuntimeState, WorkMetricsResponse } from '@ever-works/contracts';
import { WorkMemberRole } from '@/lib/api/enums';
import type { Work } from '@/lib/api/types-only';

const WORK = { id: 'w-1', kind: 'directory', createdAt: '2026-12-01T10:00:00.000Z' } as Work;

const { statusLabel } = vi.hoisted(() => ({ statusLabel: { current: 'Error' } }));
vi.mock('next-intl', () => ({
    useTranslations: (namespace: string) => (key: string) =>
        namespace === 'dashboard.workDetail.status' ? statusLabel.current : key,
}));
vi.mock('@/i18n/navigation', () => ({
    Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));
vi.mock('../WorkDetailContext', () => ({ useWorkDetail: () => ({ work: WORK }) }));

import { WorkStats } from './WorkStats';

function renderStats(work: Work = WORK, serverMetrics?: WorkMetricsResponse | null) {
    render(
        <WorkStats
            categoriesCount={0}
            itemsCount={0}
            tagsCount={0}
            comparisonsCount={0}
            work={work}
            serverMetrics={serverMetrics}
        />,
    );
}

describe('WorkStats: a long label', () => {
    it('breaks beside its icon instead of running under it', () => {
        renderStats();
        expect(screen.getByText('generationStatus')).toHaveClass(
            'pe-5',
            'break-words',
            'hyphens-auto',
        );
    });
});

describe('WorkStats: the size of a value', () => {
    const status = () => screen.getByTestId('work-stat-value-generation-status');
    const lettersOf = (label: string) => {
        statusLabel.current = label;
        renderStats();
        return status().style.getPropertyValue('--letters');
    };

    it.each([
        ['a short word', 'Error', '5'],
        ['a long word', 'Abgebrochen', '11'],
        ['the longest of several words', 'Не е започнато', '9'],
        ['letters with marks', 'กำลังสร้าง', '8'],
    ])('depends on the letters of the status: %s', (_, label, letters) => {
        expect(lettersOf(label)).toBe(letters);
        expect(status().className).toContain('var(--letters)');
        const tile = screen.getByTestId('work-stat-tile-generation-status');
        expect(tile).toHaveClass('@container');
    });

    it('stays as it is for a number', () => {
        renderStats();
        const items = screen.getByTestId('work-stat-value-total-items');
        expect(items).toHaveClass('text-xl', 'sm:text-2xl');
    });
});

describe('WorkStats: the numbers the server counts', () => {
    const companyFor = (userRole: WorkMemberRole) =>
        ({ ...WORK, kind: 'company', userRole }) as Work;
    const ANSWER: WorkMetricsResponse = {
        workId: 'w-1',
        organizationId: 'org-1',
        metrics: [
            { id: 'works-owned', state: 'ok', value: 4 },
            { id: 'team-members', state: 'ok', value: 3 },
            { id: 'agents', state: 'ok', value: 6 },
            { id: 'open-tasks', state: 'ok', value: 12 },
        ],
    };
    const linkOf = (name: string) => screen.queryByRole('link', { name })?.getAttribute('href');

    it('links each number to the list it counts', () => {
        renderStats(companyFor(WorkMemberRole.OWNER), ANSWER);

        expect(screen.getByTestId('work-stat-value-open-tasks')).toHaveTextContent('12');
        expect(linkOf('openTasks')).toBe('/works/w-1/tasks');
        expect(linkOf('agents')).toBe('/agents?workId=w-1&tab=organization');
        expect(linkOf('teamMembers')).toBe('/works/w-1/settings/members');
        expect(linkOf('worksOwned')).toBe('/works?organizationId=org-1');
    });

    it('sends nobody to a page their role may not open', () => {
        renderStats(companyFor(WorkMemberRole.VIEWER), ANSWER);

        expect(screen.getByTestId('work-stat-value-team-members')).toHaveTextContent('3');
        expect(linkOf('teamMembers')).toBeUndefined();
    });

    it('sends nobody to a list that is empty for them', () => {
        renderStats(companyFor(WorkMemberRole.MANAGER), ANSWER);

        expect(screen.getByTestId('work-stat-value-open-tasks')).toHaveTextContent('12');
        expect(linkOf('openTasks')).toBeUndefined();
        expect(linkOf('agents')).toBeUndefined();
    });

    it("opens the Agents of an Organization's Work for its members", () => {
        const work = { ...companyFor(WorkMemberRole.VIEWER), organizationId: 'org-1' } as Work;
        renderStats(work, ANSWER);

        expect(linkOf('agents')).toBe('/agents?workId=w-1&tab=organization');
    });

    it('says that a number could not be read instead of showing 0', () => {
        renderStats(companyFor(WorkMemberRole.OWNER), null);

        const tile = screen.getByTestId('work-stat-tile-agents');
        expect(tile).toHaveTextContent('states.readFailed');
        expect(tile).not.toHaveTextContent('0');
        expect(linkOf('agents')).toBeUndefined();
    });

    it('leads from a site that keeps its own users to its activity', () => {
        renderStats({ ...WORK, kind: 'website', userRole: WorkMemberRole.OWNER } as Work, {
            workId: 'w-1',
            organizationId: null,
            metrics: [{ id: 'registered-users', state: 'not_configured', reason: 'keptBySite' }],
        });

        expect(linkOf('states.keptBySite')).toBe('/works/w-1/activity');
    });
});

describe('WorkStats: the Deploy Status of an App', () => {
    const APP = { ...WORK, kind: 'app', website: null } as unknown as Work;

    async function renderApp(appState?: Promise<AppRuntimeState | null>) {
        await act(async () => {
            render(
                <WorkStats
                    categoriesCount={0}
                    itemsCount={0}
                    tagsCount={0}
                    comparisonsCount={0}
                    work={APP}
                    appState={appState}
                />,
            );
        });
        return screen.getByTestId('work-stat-tile-deploy-status');
    }

    it.each([
        ['live', 'live'],
        ['degraded', 'degraded'],
        ['unreachable', 'unreachable'],
        ['paused', 'paused'],
    ] as const)('says the state of the App: %s', async (state, label) => {
        const tile = await renderApp(Promise.resolve(state));

        expect(screen.getByTestId('work-stat-value-deploy-status')).toHaveTextContent(label);
        expect(tile).not.toHaveTextContent('states.notDeployed');
    });

    it('asks for a first deployment only when there is none', async () => {
        const tile = await renderApp(Promise.resolve('not-deployed'));

        expect(tile).toHaveTextContent('—');
        expect(tile).toHaveTextContent('states.notDeployed');
    });

    it('says that the state could not be read', async () => {
        const tile = await renderApp(Promise.resolve(null));

        expect(tile).toHaveTextContent('states.unavailable');
        expect(tile).not.toHaveTextContent('states.notDeployed');
    });

    it('makes no claim while the state is still being read', async () => {
        const tile = await renderApp(new Promise(() => undefined));

        expect(tile).toHaveTextContent('—');
        expect(tile).not.toHaveTextContent('states.');
    });
});
