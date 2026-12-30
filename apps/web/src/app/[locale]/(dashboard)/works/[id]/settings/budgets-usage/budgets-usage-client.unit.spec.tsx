import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const page = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, vars?: Record<string, unknown>) =>
        vars ? `${key}:${JSON.stringify(vars)}` : key,
    useLocale: () => page.locale,
}));

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children?: React.ReactNode }) => <a>{children}</a>,
}));
const toastSuccess = vi.fn();
const toastError = vi.fn();
vi.mock('sonner', () => ({
    toast: {
        success: (...args: any[]) => toastSuccess(...args),
        error: (...args: any[]) => toastError(...args),
    },
}));

const createBudget = vi.fn();
const updateBudget = vi.fn();
const deleteBudget = vi.fn();
vi.mock('@/app/actions/dashboard/budgets', () => ({
    createBudget: (...args: any[]) => createBudget(...args),
    updateBudget: (...args: any[]) => updateBudget(...args),
    deleteBudget: (...args: any[]) => deleteBudget(...args),
}));

import { BudgetsUsageClient } from './budgets-usage-client';

/**
 * EW-602 — BudgetsUsageClient is the per-Work settings page that
 * lists existing budgets, lets a MANAGER+ create / edit / delete them,
 * and offers a CSV export. This spec is intentionally narrow: it
 * verifies the high-level rendering branches and a few interaction
 * paths without trying to drive every form variant — those are best
 * exercised end-to-end via Playwright.
 */
describe('BudgetsUsageClient', () => {
    function makeProps(overrides: Partial<any> = {}) {
        return {
            workId: 'work-1',
            initialSummary: {
                periodLabel: 'May 2026',
                periodStart: '2026-05-01T00:00:00.000Z',
                periodEnd: '2026-06-01T00:00:00.000Z',
                currency: 'usd',
                totalSpendCents: 1234,
                perPlugin: [],
                globalBudget: null,
            },
            initialBudgets: [],
            availablePlugins: [],
            ...overrides,
        };
    }

    beforeEach(() => {
        page.locale = 'en';
        createBudget.mockReset().mockResolvedValue({ success: false });
        updateBudget.mockReset().mockResolvedValue({ success: false });
    });

    it('renders the title, description, and current period spend', () => {
        const { container } = render(<BudgetsUsageClient {...(makeProps() as any)} />);
        expect(container.textContent).toContain('title');
        expect(container.textContent).toContain('description');
        expect(container.textContent).toContain('May 2026');
        expect(container.textContent).toContain('$12.34');
    });

    it('shows the empty plugin-budgets message when no plugin budgets exist', () => {
        const { container } = render(<BudgetsUsageClient {...(makeProps() as any)} />);
        // The "empty" key for the pluginCaps namespace
        expect(container.textContent).toContain('empty');
    });

    it('lists existing plugin budgets with their pluginId visible', () => {
        const props = makeProps({
            initialBudgets: [
                {
                    id: 'b1',
                    workId: 'work-1',
                    scope: 'plugin',
                    pluginId: 'openai',
                    monthlyCapCents: 5000,
                    currency: 'usd',
                    allowOverage: false,
                },
            ],
        });
        const { container } = render(<BudgetsUsageClient {...(props as any)} />);
        expect(container.textContent).toContain('openai');
    });

    it('keeps room for the spent amount, so the field of a plugin moves below it on a phone', () => {
        const props = makeProps({
            initialBudgets: [
                {
                    id: 'b1',
                    workId: 'work-1',
                    scope: 'plugin',
                    pluginId: 'openai',
                    monthlyCapCents: 5000,
                    currency: 'usd',
                    allowOverage: false,
                },
            ],
        });
        render(<BudgetsUsageClient {...(props as any)} />);

        const spent = screen.getByText(/^rowSpend/).parentElement;
        expect(spent).toHaveClass('flex-1', 'min-w-48');
        expect(spent?.parentElement).toHaveClass('flex-wrap');

        const save = screen.getByRole('button', { name: 'saveButton' });
        const remove = screen.getByRole('button', { name: 'deleteAria' });
        expect(remove.parentElement).toBe(save.parentElement);
        expect(save.parentElement).not.toBe(spent?.parentElement);
    });

    // The page behind the alert's button said 150% for $250 of a $100 cap, and 100% for $99.60.
    describe('the share of a cap', () => {
        const budget = (scope: 'global' | 'plugin', monthlyCapCents: number) => ({
            id: `b-${scope}`,
            workId: 'work-1',
            scope,
            pluginId: scope === 'plugin' ? 'openai' : null,
            monthlyCapCents,
            currency: 'usd',
            allowOverage: true,
        });

        it('says how far past the cap the Work went, with the bar full', () => {
            const props = makeProps({
                initialSummary: { ...makeProps().initialSummary, totalSpendCents: 25_000 },
                initialBudgets: [budget('global', 10_000)],
            });
            const { container } = render(<BudgetsUsageClient {...(props as any)} />);

            expect(screen.getByText(/^rowSpend/).textContent).toContain('"percent":250');
            const bar = container.querySelector('[style*="width"]');
            expect(bar?.getAttribute('style')).toContain('width: 100%');
        });

        it('never says the whole cap of a plugin while its spend is below it', () => {
            const props = makeProps({
                initialSummary: {
                    ...makeProps().initialSummary,
                    perPlugin: [
                        { pluginId: 'openai', capability: 'ai', units: 10, costCents: 9_960 },
                    ],
                },
                initialBudgets: [budget('plugin', 10_000)],
            });
            render(<BudgetsUsageClient {...(props as any)} />);

            expect(screen.getByText(/^rowSpend/).textContent).toContain('"percent":99');
        });
    });

    it('renders the spend-by-plugin breakdown table when perPlugin is non-empty', () => {
        const props = makeProps({
            initialSummary: {
                periodLabel: 'May 2026',
                periodStart: '2026-05-01T00:00:00.000Z',
                periodEnd: '2026-06-01T00:00:00.000Z',
                currency: 'usd',
                totalSpendCents: 2500,
                perPlugin: [
                    { pluginId: 'openai', capability: 'ai', units: 100, costCents: 1500 },
                    { pluginId: 'tavily', capability: 'search', units: 5, costCents: 1000 },
                ],
                globalBudget: null,
            },
        });
        render(<BudgetsUsageClient {...(props as any)} />);
        // Use unique strings to avoid duplicate-text false positives
        expect(screen.getAllByText('openai').length).toBeGreaterThan(0);
        expect(screen.getAllByText('tavily').length).toBeGreaterThan(0);
        expect(screen.getByText('$15.00')).toBeTruthy();
        expect(screen.getByText('$10.00')).toBeTruthy();
    });

    it('exposes an export-CSV button that triggers a fetch to the export endpoint', async () => {
        const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
            new Response('header\n', {
                status: 200,
                headers: { 'content-disposition': 'attachment; filename="usage.csv"' },
            }) as any,
        );
        // jsdom doesn't ship URL.createObjectURL — stub it.
        const createObjectURL = vi.fn(() => 'blob:mock');
        const revokeObjectURL = vi.fn();
        Object.defineProperty(global.URL, 'createObjectURL', {
            writable: true,
            value: createObjectURL,
        });
        Object.defineProperty(global.URL, 'revokeObjectURL', {
            writable: true,
            value: revokeObjectURL,
        });
        try {
            render(<BudgetsUsageClient {...(makeProps() as any)} />);
            // Two buttons: header has download icon + label. Click the first one matching downloadCsv.
            const buttons = screen.getAllByRole('button');
            const exportButton = buttons.find((b) => /downloadCsv/.test(b.textContent ?? ''));
            expect(exportButton).toBeDefined();
            await userEvent.click(exportButton!);
            expect(fetchSpy).toHaveBeenCalledWith(
                '/api/works/work-1/usage/export?format=csv',
                expect.objectContaining({ method: 'GET', cache: 'no-store' }),
            );
            expect(createObjectURL).toHaveBeenCalled();
        } finally {
            fetchSpy.mockRestore();
        }
    });

    it('says in the page language that the export failed, without the number of the error', async () => {
        const fetchSpy = vi
            .spyOn(global, 'fetch')
            .mockResolvedValue(new Response(null, { status: 404 }));
        try {
            render(<BudgetsUsageClient {...(makeProps() as any)} />);
            const buttons = screen.getAllByRole('button');
            const exportButton = buttons.find((b) => /downloadCsv/.test(b.textContent ?? ''));
            await userEvent.click(exportButton!);
            await waitFor(() => expect(toastError).toHaveBeenCalledWith('csvFailed'));
        } finally {
            fetchSpy.mockRestore();
        }
    });

    it('falls back to "this period" label and currency=usd when initialSummary is null', () => {
        const props = makeProps({ initialSummary: null });
        const { container } = render(<BudgetsUsageClient {...(props as any)} />);
        expect(container.textContent).toContain('this period');
        // formatCents uses 'usd' fallback → renders $0.00 for the totalSpend
        expect(container.textContent).toContain('$0.00');
    });

    it('uses the global budget currency when present (not the summary currency)', () => {
        const props = makeProps({
            initialSummary: {
                periodLabel: 'May 2026',
                periodStart: '2026-05-01T00:00:00.000Z',
                periodEnd: '2026-06-01T00:00:00.000Z',
                currency: 'usd',
                totalSpendCents: 2500,
                perPlugin: [],
                globalBudget: null,
            },
            initialBudgets: [
                {
                    id: 'b-global',
                    workId: 'work-1',
                    scope: 'global',
                    pluginId: null,
                    monthlyCapCents: 10000,
                    currency: 'eur',
                    allowOverage: false,
                },
            ],
        });
        const { container } = render(<BudgetsUsageClient {...(props as any)} />);
        // €25.00 from EUR formatting wins over the 'usd' on the summary
        expect(container.textContent).toMatch(/€25\.00/);
    });

    describe('a typed limit', () => {
        const budget = (scope: 'global' | 'plugin') => ({
            id: `budget-${scope}`,
            workId: 'work-1',
            scope,
            pluginId: scope === 'plugin' ? 'openai' : null,
            monthlyCapCents: 700,
            currency: 'usd',
            allowOverage: false,
        });

        const typeInto = async (field: HTMLElement, value: string) => {
            await userEvent.clear(field);
            await userEvent.type(field, value);
        };

        it('keeps the comma for the whole Work on a German page', async () => {
            page.locale = 'de';
            render(<BudgetsUsageClient {...(makeProps() as any)} />);
            const field = screen.getByLabelText(/capLabel/, { selector: '[placeholder="50,00"]' });

            await typeInto(field, '12,50');
            await userEvent.click(screen.getByText('createButton'));

            await waitFor(() => expect(createBudget).toHaveBeenCalledTimes(1));
            expect(JSON.stringify(createBudget.mock.calls[0])).toContain('"monthlyCapCents":1250');
        });

        it('shows a stored plugin limit with the comma of the page and saves a new one', async () => {
            page.locale = 'de';
            const props = makeProps({ initialBudgets: [budget('plugin')] });
            render(<BudgetsUsageClient {...(props as any)} />);

            await typeInto(screen.getByDisplayValue('7,00'), '12,50');
            await userEvent.click(screen.getByText('saveButton'));

            await waitFor(() => expect(updateBudget).toHaveBeenCalledTimes(1));
            expect(JSON.stringify(updateBudget.mock.calls[0])).toContain('"monthlyCapCents":1250');
        });

        it('keeps the comma of a new plugin limit', async () => {
            page.locale = 'de';
            const plugin = { pluginId: 'openai', name: 'OpenAI' };
            const props = makeProps({ availablePlugins: [plugin] });
            render(<BudgetsUsageClient {...(props as any)} />);

            await userEvent.type(screen.getByRole('combobox'), 'openai');
            await userEvent.click(await screen.findByRole('option'));
            await typeInto(screen.getByPlaceholderText('20,00'), '12,50');
            await userEvent.click(screen.getByText('addButton'));

            await waitFor(() => expect(createBudget).toHaveBeenCalledTimes(1));
            expect(JSON.stringify(createBudget.mock.calls[0])).toContain('"monthlyCapCents":1250');
        });

        it('asks which amount 1.234 is in the currency of the limit', async () => {
            page.locale = 'de';
            const stored = { ...budget('global'), currency: 'eur' };
            const props = makeProps({ initialBudgets: [stored] });
            render(<BudgetsUsageClient {...(props as any)} />);

            await typeInto(screen.getByDisplayValue('7,00'), '1.234');
            await userEvent.click(screen.getByText('saveButton'));
            expect(updateBudget).not.toHaveBeenCalled();

            const question = within(screen.getByTestId('amount-choice'));
            await userEvent.click(question.getByText(/^1\.234,00\s€$/));
            await waitFor(() => expect(updateBudget).toHaveBeenCalledTimes(1));
            expect(JSON.stringify(updateBudget.mock.calls[0])).toContain(
                '"monthlyCapCents":123400',
            );
        });

        const WITHOUT_A_NUMBER = ['$', '€', 'usd', ' ', '.', ',', '-'];

        it.each(['global', 'plugin'] as const)(
            'saves nothing for a %s limit without a number',
            async (scope) => {
                const props = makeProps({ initialBudgets: [budget(scope)] });
                render(<BudgetsUsageClient {...(props as any)} />);
                const field = screen.getByDisplayValue('7.00');
                for (const typed of WITHOUT_A_NUMBER) {
                    await typeInto(field, typed);
                    await userEvent.click(screen.getByText('saveButton'));
                    expect(updateBudget, typed).not.toHaveBeenCalled();
                }
            },
        );

        it('saves nothing for a new plugin limit without a number', async () => {
            const plugin = { pluginId: 'openai', name: 'OpenAI' };
            const props = makeProps({ availablePlugins: [plugin] });
            render(<BudgetsUsageClient {...(props as any)} />);
            await userEvent.type(screen.getByRole('combobox'), 'openai');
            await userEvent.click(await screen.findByRole('option'));
            for (const typed of WITHOUT_A_NUMBER) {
                await typeInto(screen.getByPlaceholderText('20.00'), typed);
                await userEvent.click(screen.getByText('addButton'));
                expect(createBudget, typed).not.toHaveBeenCalled();
            }
        });

        it('steps by one cent with the arrow keys and never reaches zero', async () => {
            const props = makeProps({ initialBudgets: [budget('global')] });
            render(<BudgetsUsageClient {...(props as any)} />);
            const field = screen.getByDisplayValue('7.00');

            await userEvent.type(field, '{ArrowUp}');
            expect(field).toHaveDisplayValue('7.01');

            await typeInto(field, '0.02');
            await userEvent.type(field, '{ArrowDown}{ArrowDown}{ArrowDown}');
            expect(field).toHaveDisplayValue('0.01');
        });
    });
});
