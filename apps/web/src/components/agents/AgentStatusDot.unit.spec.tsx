import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import type { AgentStatusDto } from '@ever-works/contracts';
import messages from '../../../messages/en.json';
import { AgentStatusDot } from './AgentStatusDot';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

const NOW = new Date('2026-12-28T12:00:00.000Z');
const HOUR_AGO = '2026-12-28T11:00:00.000Z';

function show(status: Partial<AgentStatusDto> & Pick<AgentStatusDto, 'reason'>, compact = false) {
    render(
        <NextIntlClientProvider locale="en" messages={messages} now={NOW} timeZone="UTC">
            <AgentStatusDot
                status={{ agentId: 'a1', inFlightCount: 0, heldCount: 0, ...status }}
                compact={compact}
            />
        </NextIntlClientProvider>,
    );
    return within(screen.getByTestId('agent-status-dot'));
}

describe('AgentStatusDot', () => {
    it.each<[Partial<AgentStatusDto> & Pick<AgentStatusDto, 'reason'>, string, RegExp]>([
        [{ reason: 'working' }, 'Working', /A run is in progress\./],
        [{ reason: 'idle' }, 'Idle', /It runs when you give it work\./],
        [
            { reason: 'waitingOnYou', openDecisionCount: 2 },
            'Waiting on you',
            /2 decisions are waiting for your answer\./,
        ],
        [
            { reason: 'pausedByYou', since: HOUR_AGO },
            'Paused by you',
            /It picks up nothing new until you resume it\./,
        ],
        [{ reason: 'pausedByYou' }, 'Paused', /It picks up nothing new until you resume it\./],
        [
            { reason: 'blockedOnCredential', subjectLabel: 'Acme AI' },
            'Blocked on a credential',
            /Acme AI refused this Agent's account\./,
        ],
        [
            { reason: 'stoppedByFailures', failureCount: 3 },
            'Hit an error',
            /3 runs failed in a row\./,
        ],
        [{ reason: 'stoppedAtACap' }, 'Stopped at a spending cap', /used up its budget/],
        [
            { reason: 'stoppedAtACap', capScope: 'account' },
            'Stopped at a spending cap',
            /Your account has reached its monthly spending cap/,
        ],
        [
            { reason: 'blockedOnCredential', linkKind: 'connection', subjectLabel: 'Team key' },
            'Its AI key was refused',
            /Team key/,
        ],
        [{ reason: 'stoppedByThePlatform' }, 'Stopped by the platform', /stopped all Agents/],
        [{ reason: 'blockedOnSchedule' }, 'Stopped by its schedule', /no upcoming time/],
        [{ reason: 'notStarted' }, 'Not started', /has never run/],
        [{ reason: 'archived' }, 'Archived', /Restore it to use it again/],
    ])('says %o in words, never in colour alone', (status, headline, sentence) => {
        const dot = show(status);

        expect(dot.getByText(headline)).toBeTruthy();
        expect(dot.getByText(sentence)).toBeTruthy();
    });

    it('shows the note of a pause', () => {
        show({ reason: 'pausedByYou', since: HOUR_AGO, note: 'Waiting for the price list' });

        expect(screen.getByTestId('agent-pause-note').textContent).toBe(
            'Waiting for the price list',
        );
    });

    it('leads from a failure to the run that failed', () => {
        const dot = show({
            reason: 'stoppedByFailures',
            failureCount: 1,
            linkKind: 'run',
            linkId: 'run-9',
        });

        const link = dot.getByRole('link', { name: 'See the failing run' });
        expect(link.getAttribute('href')).toContain('run-9');
    });

    it('leads from a stop to the page that solves it', () => {
        const dot = show({ reason: 'stoppedAtACap' });

        const link = dot.getByRole('link', { name: 'Open the budget' });
        expect(link.getAttribute('href')).toContain('/agents/a1/');
    });

    it('leads to the cap of the account when that one is reached', () => {
        const dot = show({ reason: 'stoppedAtACap', capScope: 'account' });

        const link = dot.getByRole('link', { name: 'Change the cap' });
        expect(link.getAttribute('href')).toBe('/settings/work-agent#account-budgets');
    });

    it('leads from a refused AI key to the AI accounts', () => {
        const dot = show({
            reason: 'blockedOnCredential',
            linkKind: 'connection',
            linkId: 'account-1',
            subjectLabel: 'Team key',
        });

        const link = dot.getByRole('link', { name: 'Check the key' });
        expect(link.getAttribute('href')).toBe('/settings/models');
    });

    it('says when an Agent keeps stopping', () => {
        const loop = show({ reason: 'stoppedByFailures', failureCount: 1, repeatCount: 4 });
        expect(loop.getByText('Stopped for this reason 4 times in a row.')).toBeTruthy();
    });

    it('does not count the pauses of a person', () => {
        const dot = show({ reason: 'pausedByYou', since: HOUR_AGO, repeatCount: 4 });
        expect(dot.queryByText(/times in a row/)).toBeNull();
    });

    it('keeps to the headline in a list', () => {
        const dot = show({ reason: 'stoppedAtACap' }, true);

        expect(dot.getByText('Stopped at a spending cap')).toBeTruthy();
        expect(dot.queryByRole('link')).toBeNull();
    });
});
