import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { Agent, AgentScorecardMetric } from '@/lib/api/agents';

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ refresh: vi.fn() }),
    Link: () => null,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const updateAgentAction = vi.fn();
vi.mock('@/app/actions/agents', () => ({
    updateAgentAction: (...args: unknown[]) => updateAgentAction(...args),
}));

import { AgentScorecardCard } from './AgentScorecardCard';

const RATING: AgentScorecardMetric = {
    key: 'rating',
    label: 'Rating',
    target: 4.5,
    current: 1.234,
    floor: null,
    stretch: null,
    unit: null,
    period: 'weekly',
};

function openCard(locale: string, scorecard: AgentScorecardMetric[] = [RATING]) {
    const agent = { id: 'agent-1', scorecard } as unknown as Agent;
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <AgentScorecardCard agent={agent} />
        </NextIntlClientProvider>,
    );
    const texts = localeMessages(locale).dashboard.agentsPage.scorecard;
    const field = (name: keyof typeof texts.fields, row = 0) =>
        screen.getAllByRole<HTMLInputElement>('textbox', { name: texts.fields[name] })[row];
    const type = async (name: keyof typeof texts.fields, text: string, row = 0) => {
        await userEvent.clear(field(name, row));
        await userEvent.type(field(name, row), text);
    };
    const edit = () => userEvent.click(screen.getByTestId('scorecard-edit'));
    const save = () => userEvent.click(screen.getByTestId('scorecard-save'));
    return { texts, field, type, edit, save };
}

const savedMetrics = () => updateAgentAction.mock.calls[0][1].scorecard;

describe('AgentScorecardCard: its numbers', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        updateAgentAction.mockImplementation(async (_id, input) => input);
    });

    it.each([
        ['de', '1,234 / 4,5'],
        ['en', '1.234 / 4.5'],
    ])('shows them the way a %s page writes them', (locale, text) => {
        openCard(locale);
        expect(screen.getByTestId('scorecard-metric-rating')).toHaveTextContent(text);
    });

    it.each([
        ['de', '12,50', 12.5],
        ['de', '12.50', 12.5],
        ['de', '-2,5', -2.5],
        ['en', '12.50', 12.5],
        ['en', '1,234.5', 1234.5],
        ['en', '20000', 20000],
    ])('on a %s page saves the target %s as %s', async (locale, typed, target) => {
        const { type, edit, save } = openCard(locale);
        await edit();
        await type('target', typed);
        await save();

        await waitFor(() => expect(updateAgentAction).toHaveBeenCalledTimes(1));
        expect(savedMetrics()).toEqual([{ ...RATING, target }]);
    });

    it('saves what was not touched exactly as it is stored', async () => {
        const { edit, save } = openCard('de');
        await edit();
        await save();

        await waitFor(() => expect(updateAgentAction).toHaveBeenCalledTimes(1));
        expect(savedMetrics()).toEqual([RATING]);
    });

    it('asks which number 1.234 is and takes the one that is picked', async () => {
        const { type, edit, save, texts } = openCard('de');
        await edit();
        await type('target', '1.234');
        await save();
        expect(toast.error).toHaveBeenCalledWith(texts.errors.numbersRequired);
        expect(updateAgentAction).not.toHaveBeenCalled();

        await userEvent.click(within(screen.getByTestId('number-choice')).getByText('1234'));
        await save();

        await waitFor(() => expect(updateAgentAction).toHaveBeenCalledTimes(1));
        expect(savedMetrics()[0].target).toBe(1234);
    });

    it.each(['target', 'current', 'floor', 'stretch'] as const)(
        'refuses a %s that is no number',
        async (name) => {
            const { type, edit, save, texts } = openCard('de');
            await edit();
            await type(name, 'abc');
            await save();

            expect(toast.error).toHaveBeenCalledWith(texts.errors.numbersRequired);
            expect(updateAgentAction).not.toHaveBeenCalled();
        },
    );

    it('takes an empty floor, and no empty target', async () => {
        const { type, edit, save, field, texts } = openCard('en', [{ ...RATING, floor: 1 }]);
        await edit();
        await userEvent.clear(field('floor'));
        await userEvent.clear(field('target'));
        await save();
        expect(toast.error).toHaveBeenCalledWith(texts.errors.numbersRequired);

        await type('target', '5');
        await save();

        await waitFor(() => expect(updateAgentAction).toHaveBeenCalledTimes(1));
        expect(savedMetrics()).toEqual([{ ...RATING, target: 5, floor: null }]);
    });

    it('keeps each typed text with its own new metric when another one is removed', async () => {
        const { edit, field, type, texts } = openCard('de', []);
        const { removeUnnamedMetric } = localeMessages('de').dashboard.agentsPage.scorecardEditor;
        await edit();
        await userEvent.click(screen.getByRole('button', { name: texts.addMetric }));
        await userEvent.click(screen.getByRole('button', { name: texts.addMetric }));
        await type('target', '1.234', 0);
        await type('target', '7,5', 1);
        expect(screen.getByTestId('number-choice')).toBeInTheDocument();

        await userEvent.click(screen.getAllByRole('button', { name: removeUnnamedMetric })[0]);

        expect(field('target')).toHaveDisplayValue('7,5');
        expect(screen.queryByTestId('number-choice')).toBeNull();
    });
});
