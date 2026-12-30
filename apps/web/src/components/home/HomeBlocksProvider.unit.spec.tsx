import { useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { HomeHideableBlockId, HomeSummaryDto } from '@ever-works/contracts';
import type { HiddenHomeBlocksChange } from '@/app/actions/dashboard/home-preferences';

import messages from '../../../messages/en.json';

const { updateHomePreferencesAction, toast } = vi.hoisted(() => ({
    updateHomePreferencesAction: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/app/actions/dashboard/home-preferences', () => ({ updateHomePreferencesAction }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/lib/hooks/use-active-scope', () => ({
    useActiveScope: () => ({ slug: null, activeOrganization: null }),
}));
vi.mock('./HomeStartComposer', () => ({
    HomeStartComposer: () => <div data-testid="home-composer" />,
}));

import { HiddenHomeBlocks } from './HiddenHomeBlocks';
import { HomeBlocksProvider } from './HomeBlocksProvider';
import { HomeMorningStack } from './HomeMorningStack';

const SUMMARY: HomeSummaryDto = {
    computedAt: '2026-12-28T07:00:00.000Z',
    timezone: 'UTC',
    timezoneFallback: false,
    day: { date: '2026-12-28', from: '2026-12-28T00:00:00.000Z', to: '2026-12-29T00:00:00.000Z' },
    needsYou: { status: 'ok', data: { rows: [], total: 0, overdueCount: 0, blockingCount: 0 } },
    glance: { status: 'ok', data: { needsYou: 0, workingNow: 0, doneToday: 4, failedToday: 0 } },
    today: { status: 'ok', data: { ran: [], due: [], dueTotal: 0 } },
    thisWeek: { status: 'failed', errorKey: 'timeout', data: null },
    workingNow: { status: 'ok', data: { rows: [], total: 0 } },
    recentActivity: { status: 'ok', data: { entries: [] } },
};

const BROKEN = [
    { kind: 'agent-error' as const, id: 'agent-1', name: 'Research', href: '/agents/agent-1' },
] as unknown as Parameters<typeof HomeMorningStack>[0]['attentionItems'];

interface HomeProps {
    hiddenBlocks: readonly HomeHideableBlockId[] | null;
    summary?: HomeSummaryDto;
    attentionItems?: Parameters<typeof HomeMorningStack>[0]['attentionItems'];
    stoppedSchedules?: number;
}

/** The page as the server renders it: a saved choice comes back as its next props. */
function Home({
    hiddenBlocks,
    summary = SUMMARY,
    attentionItems = [],
    stoppedSchedules,
}: HomeProps) {
    const [stored, setStored] = useState(hiddenBlocks);
    updateHomePreferencesAction.mockImplementation(async (change: HiddenHomeBlocksChange) => {
        const { hide = [], show = [] } = change;
        setStored((now) => [...(now ?? []), ...hide].filter((id) => !show.includes(id)));
        return true;
    });
    return (
        <HomeBlocksProvider hiddenBlocks={stored}>
            <HomeMorningStack
                summary={summary}
                attentionItems={attentionItems}
                stoppedSchedules={stoppedSchedules}
                jobRuntimeConfigured
                workspaceStats={<div data-testid="home-workspace-stats" />}
            />
            <HiddenHomeBlocks />
        </HomeBlocksProvider>
    );
}

function renderHome(props: HomeProps) {
    return render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <Home {...props} />
        </NextIntlClientProvider>,
    );
}

async function hideThroughMenu(block: string) {
    fireEvent.click(screen.getByRole('button', { name: `Options for “${block}”` }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Hide this' }));
}

const block = (id: string) => screen.queryByTestId(`home-block-${id}`);

describe('hiding blocks of Home', () => {
    beforeEach(() => {
        updateHomePreferencesAction.mockReset();
        toast.success.mockReset();
        toast.error.mockReset();
    });

    it('hides a block, saves it and says where it went', async () => {
        renderHome({ hiddenBlocks: [] });
        expect(screen.queryByTestId('home-hidden-blocks')).toBeNull();

        await hideThroughMenu('Today');

        await waitFor(() => expect(block('today')).toBeNull());
        expect(updateHomePreferencesAction).toHaveBeenCalledWith({ hide: ['today'] });
        await waitFor(() =>
            expect(toast.success).toHaveBeenCalledWith(
                '“Today” is hidden. You can bring it back at the end of the page.',
            ),
        );
        expect(screen.getByRole('button', { name: 'Show hidden blocks (1)' })).toBeInTheDocument();
        expect(block('thisWeek')).toBeInTheDocument();
    });

    it('brings blocks back one by one, or all together', async () => {
        renderHome({ hiddenBlocks: ['workingNow', 'today', 'recentActivity'] });
        fireEvent.click(screen.getByRole('button', { name: 'Show hidden blocks (3)' }));

        fireEvent.click(screen.getByRole('button', { name: 'Show “Today”' }));
        await waitFor(() => expect(block('today')).toBeInTheDocument());
        expect(updateHomePreferencesAction).toHaveBeenLastCalledWith({ show: ['today'] });
        expect(block('workingNow')).toBeNull();

        fireEvent.click(await screen.findByRole('button', { name: 'Show all' }));
        await waitFor(() => expect(block('recentActivity')).toBeInTheDocument());
        expect(block('workingNow')).toBeInTheDocument();
        expect(updateHomePreferencesAction).toHaveBeenLastCalledWith({
            show: ['workingNow', 'recentActivity'],
        });
        await waitFor(() => expect(screen.queryByTestId('home-hidden-blocks')).toBeNull());
    });

    it('loads a block that comes back instead of calling it broken', async () => {
        const withoutToday = { ...SUMMARY };
        delete withoutToday.today;
        renderHome({ hiddenBlocks: ['today'], summary: withoutToday });

        fireEvent.click(screen.getByRole('button', { name: 'Show hidden blocks (1)' }));
        fireEvent.click(screen.getByRole('button', { name: 'Show “Today”' }));

        await waitFor(() => expect(block('today')).toHaveAttribute('data-state', 'loading'));
    });

    it('puts the block back and says so when the choice is not saved', async () => {
        renderHome({ hiddenBlocks: [] });
        updateHomePreferencesAction.mockImplementation(async () => false);

        await hideThroughMenu('Recent activity');

        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith('That was not saved. Try again.'),
        );
        await waitFor(() => expect(block('recentActivity')).toBeInTheDocument());
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('shows everything and offers no hiding when the choice could not be read', () => {
        renderHome({ hiddenBlocks: null });

        for (const id of ['needsYou', 'workingNow', 'today', 'thisWeek', 'recentActivity']) {
            expect(block(id)).toBeInTheDocument();
        }
        expect(screen.queryByRole('button', { name: /Options for/ })).toBeNull();
        expect(screen.queryByTestId('home-hidden-blocks')).toBeNull();
    });

    it('keeps the composer, the counters and what is broken when every block is hidden', () => {
        renderHome({
            hiddenBlocks: ['needsYou', 'workingNow', 'today', 'thisWeek', 'recentActivity'],
            attentionItems: BROKEN,
        });

        const page = within(screen.getByTestId('home-morning'));
        expect(page.getByTestId('home-composer')).toBeInTheDocument();
        expect(page.getByTestId('home-workspace-stats')).toBeInTheDocument();
        expect(page.getByTestId('dashboard-attention')).toBeInTheDocument();
        expect(block('needsYou')).toBeNull();
    });

    it('still leads to all stopped schedules when "Needs you" is hidden', () => {
        renderHome({ hiddenBlocks: ['needsYou'], attentionItems: BROKEN, stoppedSchedules: 4 });

        expect(screen.getByTestId('attention-all-paused')).toBeInTheDocument();
    });

    it('offers to hide a block that failed to load', () => {
        renderHome({ hiddenBlocks: [] });

        expect(block('thisWeek')).toHaveAttribute('data-state', 'failed');
        expect(screen.getByRole('button', { name: 'Options for “This week”' })).toBeInTheDocument();
    });
});
