import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderInEnglish as render } from '@/lib/__tests__/english-texts';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/onboarding/roster', () => ({
    getRosterState: vi.fn(),
    acknowledgeRoster: vi.fn(),
}));
vi.mock('./RosterIntroduction', () => ({ RosterIntroduction: () => null }));

import { RosterProvisionProgress } from './RosterProvisionProgress';
import type { RosterStateResponse } from '@/lib/api/onboarding';
import type { LaneOutcome } from '@ever-works/contracts/api';

/**
 * The English texts of a partial run that stopped for a reason other than
 * seats: the panel counts the agents that were not set up, in the singular
 * and the plural, and says nothing about free seats it never checked.
 */
function partialRun(
    outcomes: readonly LaneOutcome[],
    state: 'partial' | 'failed' = 'partial',
): RosterStateResponse {
    const lanes = outcomes.map((outcome, index) => ({
        laneKey: `lane-${index}`,
        templateSlug: 'template',
        requestedName: `Agent ${index}`,
        outcome,
        failureReason: outcome === 'failed' ? 'unknown' : undefined,
    }));
    return {
        state,
        provisioning: {
            runId: 'run-1',
            blueprintSlug: 'general',
            state,
            startedAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
            lanes: lanes as never,
        },
        acknowledgedAt: null,
        agents: [],
        canCreateAgents: true,
    };
}

describe('RosterProvisionProgress texts in English', () => {
    it('says one agent was not set up', () => {
        render(
            <RosterProvisionProgress
                runId="run-1"
                initialState={partialRun(['created', 'created', 'created', 'failed'])}
            />,
        );

        const partial = screen.getByTestId('roster-provision-partial');
        expect(partial).toHaveTextContent('1 agent was not set up.');
        expect(partial).not.toHaveTextContent(/seat|room/i);
    });

    it('says two agents were not set up', () => {
        render(
            <RosterProvisionProgress
                runId="run-1"
                initialState={partialRun(['created', 'created', 'failed', 'failed'])}
            />,
        );

        expect(screen.getByTestId('roster-provision-partial')).toHaveTextContent(
            '2 agents were not set up.',
        );
    });

    it('says the plan has no more free seats and leads to the plans', () => {
        const state = partialRun(['created', 'created', 'skippedNoSeat', 'skippedNoSeat']);
        render(<RosterProvisionProgress runId="run-1" initialState={state} />);

        expect(screen.getByTestId('roster-provision-partial')).toHaveTextContent(
            'Your plan has no more free seats. The ones we made are ready to work.',
        );
        expect(screen.getByRole('link', { name: 'See plans' })).toHaveAttribute(
            'href',
            '/settings/billing',
        );
    });

    it('says nothing was created when no seat was free', () => {
        const state = partialRun(['skippedNoSeat', 'skippedNoSeat'], 'failed');
        render(<RosterProvisionProgress runId="run-1" initialState={state} />);

        const failed = screen.getByTestId('roster-provision-failed');
        expect(failed).toHaveTextContent('Your plan has no free seats');
        expect(failed).toHaveTextContent('Nothing was created. Your plan needs more seats.');
        expect(screen.getByRole('button', { name: 'Back to my team' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });
});
