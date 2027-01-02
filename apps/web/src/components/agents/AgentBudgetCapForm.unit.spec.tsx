import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AgentBudgetSnapshot } from '@/lib/api/agents';

const { setCapMock, toastSuccess, toastError } = vi.hoisted(() => ({
    setCapMock: vi.fn(),
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
}));

const page = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('next-intl', () => ({
    useLocale: () => page.locale,
    useTranslations: () => (key: string, values?: Record<string, unknown>) =>
        values ? `${key}:${JSON.stringify(values)}` : key,
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('sonner', () => ({ toast: { success: toastSuccess, error: toastError } }));
vi.mock('@/app/actions/agents', () => ({ setAgentBudgetCapAction: setCapMock }));

import { AgentBudgetCapForm } from './AgentBudgetCapForm';

function snapshot(overrides: Partial<AgentBudgetSnapshot> = {}): AgentBudgetSnapshot {
    return {
        currentSpendCents: 1250,
        capCents: null,
        intervalUnit: null,
        periodStart: '2026-11-21T00:00:00.000Z',
        periodEnd: '2026-12-21T00:00:00.000Z',
        currency: 'USD',
        ...overrides,
    };
}

function capped(capCents: number): AgentBudgetSnapshot {
    return snapshot({
        capCents,
        intervalUnit: 'month',
        periodStart: '2026-12-01T00:00:00.000Z',
        periodEnd: '2027-01-01T00:00:00.000Z',
    });
}

function renderForm(initial: AgentBudgetSnapshot) {
    const onSaved = vi.fn();
    render(<AgentBudgetCapForm agentId="agent-1" snapshot={initial} onSaved={onSaved} />);
    return { onSaved };
}

function typeCap(value: string) {
    fireEvent.change(screen.getByTestId('agent-budget-cap-input'), { target: { value } });
}

describe('AgentBudgetCapForm', () => {
    beforeEach(() => {
        setCapMock.mockReset();
        toastSuccess.mockReset();
        toastError.mockReset();
        page.locale = 'en';
    });

    it('starts empty with a monthly label and no remove button when there is no cap', () => {
        renderForm(snapshot());

        expect(screen.getByTestId('agent-budget-cap-input')).toHaveDisplayValue('');
        expect(
            screen.getByText('capLabel:{"interval":"month","currency":"USD"}'),
        ).toBeInTheDocument();
        expect(screen.queryByTestId('agent-budget-cap-remove')).toBeNull();
    });

    it('shows a stored cap in dollars and labels it with its own interval', () => {
        renderForm(snapshot({ capCents: 5000, intervalUnit: 'week' }));

        expect(screen.getByTestId('agent-budget-cap-input')).toHaveDisplayValue('50.00');
        expect(
            screen.getByText('capLabel:{"interval":"week","currency":"USD"}'),
        ).toBeInTheDocument();
        expect(screen.getByTestId('agent-budget-cap-remove')).toBeInTheDocument();
    });

    it('saves the typed amount in cents and hands the new snapshot back', async () => {
        const saved = capped(5000);
        setCapMock.mockResolvedValueOnce({ ok: true, budget: saved });
        const { onSaved } = renderForm(snapshot());

        typeCap('50');
        fireEvent.click(screen.getByTestId('agent-budget-cap-save'));

        await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
        expect(setCapMock).toHaveBeenCalledWith('agent-1', 5000);
        expect(toastSuccess).toHaveBeenCalledWith('capSaved');
    });

    it('accepts a cap of zero', async () => {
        setCapMock.mockResolvedValueOnce({ ok: true, budget: capped(0) });
        renderForm(snapshot());

        typeCap('0');
        fireEvent.click(screen.getByTestId('agent-budget-cap-save'));

        await waitFor(() => expect(setCapMock).toHaveBeenCalledWith('agent-1', 0));
    });

    it('keeps the comma of an amount typed on a German page', async () => {
        page.locale = 'de';
        setCapMock.mockResolvedValueOnce({ ok: true, budget: capped(1250) });
        renderForm(snapshot());

        typeCap('12,50');
        fireEvent.click(screen.getByTestId('agent-budget-cap-save'));

        await waitFor(() => expect(setCapMock).toHaveBeenCalledWith('agent-1', 1250));
        expect(screen.getByTestId('agent-budget-cap-input')).toHaveDisplayValue('12,50');
    });

    it('asks which amount 1.234 is on a German page and saves the one that is clicked', async () => {
        page.locale = 'de';
        setCapMock.mockResolvedValueOnce({ ok: true, budget: capped(123_400) });
        renderForm(snapshot());

        typeCap('1.234');
        fireEvent.click(screen.getByTestId('agent-budget-cap-save'));

        expect(setCapMock).not.toHaveBeenCalled();
        const question = screen.getByTestId('amount-choice');
        fireEvent.click(within(question).getByText('1.234,00 $'));

        await waitFor(() => expect(setCapMock).toHaveBeenCalledWith('agent-1', 123_400));
        expect(screen.queryByTestId('amount-choice')).toBeNull();
    });

    it('steps the amount by one cent with the arrow keys, down to zero', () => {
        renderForm(snapshot({ capCents: 1 }));
        const input = screen.getByTestId('agent-budget-cap-input');

        fireEvent.keyDown(input, { key: 'ArrowUp' });
        expect(input).toHaveDisplayValue('0.02');

        fireEvent.keyDown(input, { key: 'ArrowDown' });
        fireEvent.keyDown(input, { key: 'ArrowDown' });
        fireEvent.keyDown(input, { key: 'ArrowDown' });
        expect(input).toHaveDisplayValue('0.00');
    });

    it('keeps the two step buttons, which count in the language of the page', () => {
        page.locale = 'de';
        renderForm(snapshot({ capCents: 1250 }));
        const input = screen.getByTestId('agent-budget-cap-input');

        fireEvent.mouseDown(screen.getByRole('button', { name: 'increment' }));
        expect(input).toHaveDisplayValue('12,51');

        fireEvent.mouseDown(screen.getByRole('button', { name: 'decrement' }));
        expect(input).toHaveDisplayValue('12,50');
    });

    it.each(['', '-5', 'abc', '$', '€', 'usd', ' ', '.', ',', '-'])(
        'refuses %p without calling the API',
        (value) => {
            renderForm(snapshot());

            typeCap(value);
            fireEvent.click(screen.getByTestId('agent-budget-cap-save'));

            expect(screen.getByRole('alert')).toHaveTextContent('capInvalid');
            expect(setCapMock).not.toHaveBeenCalled();
        },
    );

    it('keeps the minus and plus keys out of the field, as the API refuses a negative cap', () => {
        renderForm(snapshot());
        const input = screen.getByTestId('agent-budget-cap-input');

        expect(fireEvent.keyDown(input, { key: '-' })).toBe(false);
        expect(fireEvent.keyDown(input, { key: '+' })).toBe(false);
        expect(fireEvent.keyDown(input, { key: '5' })).toBe(true);
        expect(fireEvent.keyDown(input, { key: '.' })).toBe(true);
    });

    it('refuses a paste with a sign, which the browser would show as "5+" on an Arabic page', () => {
        renderForm(snapshot());
        const input = screen.getByTestId('agent-budget-cap-input');

        const pasteWith = (text: string) =>
            fireEvent.paste(input, { clipboardData: { getData: () => text } });

        expect(pasteWith('+5')).toBe(false);
        expect(pasteWith('-5')).toBe(false);
        expect(pasteWith('12.50')).toBe(true);
    });

    it('leaves the field as it was when a negative amount is pasted in', () => {
        renderForm(capped(5000));

        typeCap('-5');

        expect(screen.getByTestId('agent-budget-cap-input')).toHaveDisplayValue('50.00');
    });

    it('removes the cap with null', async () => {
        const cleared = snapshot();
        setCapMock.mockResolvedValueOnce({ ok: true, budget: cleared });
        const { onSaved } = renderForm(capped(5000));

        fireEvent.click(screen.getByTestId('agent-budget-cap-remove'));

        await waitFor(() => expect(onSaved).toHaveBeenCalledWith(cleared));
        expect(setCapMock).toHaveBeenCalledWith('agent-1', null);
        expect(toastSuccess).toHaveBeenCalledWith('capRemoved');
    });

    it('disables the controls while the save is in flight', async () => {
        let answerSaved: () => void = () => {
            throw new Error('setAgentBudgetCapAction was not called');
        };
        setCapMock.mockReturnValueOnce(
            new Promise((done) => {
                answerSaved = () => {
                    done({ ok: true, budget: capped(8000) });
                };
            }),
        );
        renderForm(capped(5000));

        typeCap('80');
        fireEvent.click(screen.getByTestId('agent-budget-cap-save'));

        await waitFor(() => expect(screen.getByTestId('agent-budget-cap-input')).toBeDisabled());
        expect(screen.getByTestId('agent-budget-cap-save')).toBeDisabled();
        expect(screen.getByTestId('agent-budget-cap-remove')).toBeDisabled();
        answerSaved();
        await waitFor(() =>
            expect(screen.getByTestId('agent-budget-cap-input')).not.toBeDisabled(),
        );
    });

    it("shows the API's refusal and keeps the form as it was", async () => {
        setCapMock.mockResolvedValueOnce({ ok: false, message: 'Agent not found.' });
        const { onSaved } = renderForm(snapshot());

        typeCap('50');
        fireEvent.click(screen.getByTestId('agent-budget-cap-save'));

        await waitFor(() => expect(toastError).toHaveBeenCalledWith('Agent not found.'));
        expect(onSaved).not.toHaveBeenCalled();
        expect(screen.getByTestId('agent-budget-cap-input')).toHaveDisplayValue('50');
    });

    it('falls back to a generic message when the action itself fails', async () => {
        setCapMock.mockRejectedValueOnce(new Error('network'));
        renderForm(snapshot());

        typeCap('50');
        fireEvent.click(screen.getByTestId('agent-budget-cap-save'));

        await waitFor(() => expect(toastError).toHaveBeenCalledWith('capSaveFailed'));
    });
});
