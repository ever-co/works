import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';

/**
 * The Dashboard tab's Idle behavior tile names each value the API stores
 * (`propose`, `noop`, `observe`) and shows any other stored value as written.
 * Only its owner can give the Agent a Task and sees its Tasks and runs.
 */

const { getAgent, getViewer, page } = vi.hoisted(() => ({
    getAgent: vi.fn(),
    getViewer: vi.fn(),
    page: { locale: 'en' },
}));

vi.mock('next/navigation', () => ({
    notFound: () => {
        throw new Error('NEXT_NOT_FOUND');
    },
}));
vi.mock('next-intl/server', async () => {
    const { createTranslator } = await import('next-intl');
    const { localeMessages } = await import('@/lib/__tests__/locale-messages');
    return {
        getTranslations: async (namespace: 'dashboard.agentsPage.overview') =>
            createTranslator({
                locale: page.locale,
                messages: localeMessages(page.locale),
                namespace,
            }),
    };
});
vi.mock('@/lib/api/agents', () => ({
    agentsAPI: {
        get: getAgent,
        getIdentity: vi.fn().mockResolvedValue(null),
        listAttachments: vi.fn().mockResolvedValue([]),
    },
}));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: getViewer }));
vi.mock('@/lib/fleet-flags', () => ({ isFleetEnabled: () => false }));
vi.mock('@/components/agents/AgentAttachmentsPanel', () => ({
    AgentAttachmentsPanel: () => <div data-testid="attachments" />,
}));
vi.mock('@/components/agents/AgentGuardrailsCard', () => ({
    AgentGuardrailsCard: () => <div data-testid="guardrails" />,
}));
vi.mock('@/components/agents/AgentIdentityCard', () => ({ AgentIdentityCard: () => null }));
vi.mock('@/components/agents/AgentOverviewCard', () => ({ AgentOverviewLoading: () => null }));
vi.mock('@/components/agents/AgentRecentTasks', () => ({
    AgentRecentTasks: () => <div data-testid="recent-tasks" />,
}));
vi.mock('@/components/agents/AgentRunActivity', () => ({
    AgentRunActivity: () => <div data-testid="run-activity" />,
}));
vi.mock('@/components/agents/AgentSessionsBlock', () => ({ AgentSessionsBlock: () => null }));
vi.mock('@/components/agents/AssignTaskButton', () => ({
    AssignTaskButton: () => <button data-testid="assign-task" />,
}));
vi.mock('@/components/ui/show-datetime', () => ({
    ShowDateTime: ({ value }: { value: string }) => <time>{value}</time>,
}));
vi.mock('@/components/ai/conversations/ConversationEntryButtons', () => ({
    MessageAgentButton: () => <div data-testid="message" />,
}));
vi.mock('@/components/markdown/CollapsibleMarkdown', () => ({ CollapsibleMarkdown: () => null }));
vi.mock('@/components/ui/button', () => ({ Button: () => null }));

import AgentDashboardPage from './page';

function agent(idleBehavior: string, overrides: Record<string, unknown> = {}) {
    return {
        id: 'agent-1',
        userId: 'owner-1',
        name: 'Researcher',
        slug: 'researcher',
        title: null,
        capabilities: null,
        status: 'active',
        scope: 'tenant',
        modelId: null,
        avatarMode: 'initials',
        heartbeatCadence: null,
        idleBehavior,
        pauseAfterFailures: 3,
        errorCount: 0,
        lastRunAt: null,
        lastRunStatus: null,
        nextHeartbeatAt: null,
        guardrails: null,
        ...overrides,
    };
}

async function renderDashboard() {
    const dashboard = await AgentDashboardPage({ params: Promise.resolve({ id: 'agent-1' }) });
    render(
        <NextIntlClientProvider locale={page.locale} messages={localeMessages(page.locale)}>
            {dashboard}
        </NextIntlClientProvider>,
    );
}

async function idleBehaviorTile(): Promise<HTMLElement> {
    await renderDashboard();
    const tile = screen.getByText('Idle behavior').parentElement?.parentElement;
    if (!tile) throw new Error('The Idle behavior tile is not rendered');
    return tile;
}

describe('Agent Dashboard tab — Idle behavior tile', () => {
    beforeEach(() => {
        getAgent.mockReset();
        page.locale = 'en';
    });

    it.each([
        ['propose', 'Propose work'],
        ['noop', 'Do nothing'],
        ['observe', 'Observe only'],
    ])('names the stored value %s', async (value, name) => {
        getAgent.mockResolvedValue(agent(value));

        expect(await idleBehaviorTile()).toHaveTextContent(name);
    });

    it('shows a stored value outside the enum as written', async () => {
        getAgent.mockResolvedValue(agent('sleep'));

        const tile = await idleBehaviorTile();

        expect(tile).toHaveTextContent('sleep');
        expect(tile).not.toHaveTextContent('Propose work');
    });

    it('wraps a long value onto a second line instead of cutting it short', async () => {
        getAgent.mockResolvedValue(agent('propose'));

        const tile = await idleBehaviorTile();
        const value = within(tile).getByText('Propose work');

        expect(value).not.toHaveClass('truncate');
        expect(value).toHaveClass('line-clamp-2', 'break-words');
    });
});

describe('Agent Dashboard tab: who can give the Agent a Task', () => {
    const PARTS = ['assign-task', 'recent-tasks', 'run-activity'];

    async function shownParts(viewerId: string, status = 'active'): Promise<string[]> {
        page.locale = 'en';
        getViewer.mockResolvedValue({ id: viewerId });
        getAgent.mockResolvedValue(agent('propose', { status }));
        await renderDashboard();
        return PARTS.filter((part) => screen.queryByTestId(part) !== null);
    }

    it('shows its owner the button, the Tasks and the runs', async () => {
        expect(await shownParts('owner-1')).toEqual(PARTS);
    });

    it('shows none of them to a person the Agent is shared with', async () => {
        expect(await shownParts('somebody-else')).toEqual([]);
    });

    it('leaves out for a colleague whatever would only be refused', async () => {
        const refused = ['message', 'guardrails', 'attachments'];
        const shown = () => refused.filter((part) => screen.queryByTestId(part) !== null);
        getViewer.mockResolvedValue({ id: 'somebody-else' });

        // An older API does not say who can manage the Agent.
        getAgent.mockResolvedValue(agent('propose'));
        await renderDashboard();
        expect(shown()).toEqual(refused);
        cleanup();

        getAgent.mockResolvedValue(agent('propose', { viewerCanManage: false }));
        await renderDashboard();
        expect(shown()).toEqual([]);
        expect(screen.getByText('Researcher')).toBeTruthy();
    });

    it('offers no Task for an archived Agent', async () => {
        expect(await shownParts('owner-1', 'archived')).toEqual(['recent-tasks', 'run-activity']);
    });
});

describe('Agent Dashboard tab without the identity card', () => {
    it('lets the buttons shrink to the width of a phone, so a long name is cut in the button', async () => {
        page.locale = 'en';
        getViewer.mockResolvedValue({ id: 'somebody-else' });
        getAgent.mockResolvedValue(agent('propose'));

        await renderDashboard();

        expect(screen.getByTestId('message').parentElement).toHaveClass('min-w-0', 'flex-wrap');
    });
});

describe('Agent Dashboard tab in the language of the page', () => {
    const failing = {
        status: 'active',
        scope: 'mission',
        errorCount: 1,
        pauseAfterFailures: 3,
        lastRunStatus: 'budget-blocked',
    };

    async function renderPage(locale: string, overrides: Record<string, unknown>) {
        page.locale = locale;
        getAgent.mockResolvedValue(agent('propose', overrides));
        await renderDashboard();
    }

    it('counts one error and several failures with the right form of each', async () => {
        await renderPage('en', failing);

        expect(screen.getByText('Recent runs are failing')).toBeInTheDocument();
        expect(
            screen.getByText(
                '1 error · pauses after 3 consecutive failures · last heartbeat run stopped by the budget',
            ),
        ).toBeInTheDocument();
    });

    it('says in words that a person stopped the last run', async () => {
        await renderPage('en', { lastRunStatus: 'interrupted' });

        expect(
            screen.getByText(
                '0 errors · pauses after 3 consecutive failures · last heartbeat run interrupted',
            ),
        ).toBeInTheDocument();
    });

    it('shows the last run of any kind, like the list of Agents', async () => {
        const latestRun = { status: 'failed', finishedAt: '2026-12-27T21:00:00.000Z' };
        const heartbeat = { lastRunAt: '2026-12-26T08:00:00.000Z', lastRunStatus: 'completed' };
        await renderPage('en', { latestRun, ...heartbeat });

        const tile = screen.getByText('Last run').parentElement?.parentElement;
        expect(tile).toHaveTextContent('2026-12-27T21:00:00.000Z');
        expect(screen.getByText(/ · last heartbeat run completed$/)).toBeInTheDocument();
    });

    it('shows the last heartbeat where the newest run is not known', async () => {
        await renderPage('en', { lastRunAt: '2026-12-26T08:00:00.000Z' });

        const tile = screen.getByText('Last run').parentElement?.parentElement;
        expect(tile).toHaveTextContent('2026-12-26T08:00:00.000Z');
    });

    it('warns with its icon only while runs are failing', async () => {
        await renderPage('en', {});
        expect(document.querySelector('.lucide-triangle-alert')).toBeNull();
        cleanup();

        await renderPage('en', failing);
        expect(document.querySelector('.lucide-triangle-alert')).not.toBeNull();
    });

    it('writes nothing in English on a German page', async () => {
        await renderPage('de', { ...failing, errorCount: 2 });

        const text = document.body.textContent ?? '';
        const english = [
            'No title set',
            'scope',
            'default model',
            'Manual',
            'Idle behavior',
            'Last run',
            'Next heartbeat',
            'Recent runs',
            'errors',
            'consecutive',
            'budget-blocked',
            'No capabilities',
        ];
        expect(english.filter((words) => text.includes(words))).toEqual([]);
    });
});
