import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkAgentPreferences } from '@/lib/api/work-agent';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const { savePreferences, queueRequest, toastError } = vi.hoisted(() => ({
    savePreferences: vi.fn(),
    queueRequest: vi.fn(),
    toastError: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/app/actions/server-answers', () => ({ serverAnswersAction: vi.fn() }));
vi.mock('@/app/actions/settings/work-agent', () => ({
    cancelWorkBuildRequestAction: vi.fn(),
    createWorkBuildRequestAction: queueRequest,
    updateWorkAgentPreferencesAction: savePreferences,
}));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: toastError } }));

import { WorkAgentSettings } from './WorkAgentSettings';

const PREFERENCES: WorkAgentPreferences = {
    enabled: true,
    autoApproveLowImpact: false,
    dailySuggestionsEnabled: false,
    guardrails: {
        maxWorksPerRun: 1,
        maxItemsPerWork: 10,
        maxBudgetCentsPerRun: 2500,
        requireApprovalBeforeCreate: true,
        requireApprovalBeforeDelete: true,
        requireApprovalAboveBudgetCents: 1000,
        dryRunByDefault: false,
    },
    autoGenerateCadence: null,
    autoGenerateBatchSize: null,
    autoBuildThrottlePerDay: null,
    missionDefaultOutstandingCap: null,
    maxAutoRetries: 0,
    backoffSeconds: 60,
    exponentialBackoffFactor: 2,
    accountWideMonthlyCapCents: '5000',
    accountWideAllowOverage: false,
};

type FieldKey =
    'maxBudgetPerRun' | 'approvalThreshold' | 'accountWideMonthlyCap' | 'exponentialBackoffFactor';

/** The part of the saved preferences each field stands for, in cents or as the factor. */
const SENT_VALUE: Record<FieldKey, (sent: Record<string, unknown>) => unknown> = {
    maxBudgetPerRun: (sent) => sent.maxBudgetCentsPerRun,
    approvalThreshold: (sent) => sent.requireApprovalAboveBudgetCents,
    accountWideMonthlyCap: (sent) => Number(sent.accountWideMonthlyCapCents),
    exponentialBackoffFactor: (sent) => sent.exponentialBackoffFactor,
};

const BUDGETS = ['maxBudgetPerRun', 'approvalThreshold', 'accountWideMonthlyCap'] as const;

function page(locale: string, preferences: WorkAgentPreferences) {
    return (
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <WorkAgentSettings
                preferences={preferences}
                buildRequests={[]}
                activeRun={null}
                logs={[]}
            />
        </NextIntlClientProvider>
    );
}

function openSettings(locale: string, changes: Partial<WorkAgentPreferences> = {}) {
    const texts = (localeMessages(locale) as any).dashboard.settings.workAgent;
    const view = render(page(locale, { ...PREFERENCES, ...changes }));
    const field = (key: FieldKey) => screen.getByLabelText(texts.fields[key]);
    const type = async (key: FieldKey, text: string) => {
        await userEvent.clear(field(key));
        await userEvent.type(field(key), text);
    };
    const save = async (key: FieldKey) => {
        const section = within(field(key).closest('section') as HTMLElement);
        const isGuardrail = key === 'maxBudgetPerRun' || key === 'approvalThreshold';
        const button = isGuardrail
            ? screen.getByRole('button', { name: texts.actions.saveSettings })
            : section.getByRole('button', { name: texts.actions.saveSection });
        await userEvent.click(button);
    };
    return { ...view, texts, field, type, save };
}

describe('WorkAgentSettings amounts', () => {
    beforeEach(() => {
        savePreferences.mockReset();
        savePreferences.mockResolvedValue(PREFERENCES);
        toastError.mockReset();
    });
    afterEach(cleanup);

    describe.each(BUDGETS)('%s', (key) => {
        it.each([
            ['de', '12,50', '12,50', 1250],
            ['de', '12.50', '12,50', 1250],
            ['de', '1.250,00', '1250', 125000],
            ['de', '100', '100', 10000],
            ['en', '12.50', '12.50', 1250],
            ['en', '12,50', '12.50', 1250],
            ['en', '1,234', '1234', 123400],
            ['en', '12.345', '12.35', 1235],
            ['en', '$25', '25', 2500],
            ['en', '0', '0', 0],
        ])(
            'on a %s page takes %s, shows %s and saves that',
            async (locale, typed, shown, cents) => {
                const { field, type, save } = openSettings(locale);

                await type(key, typed);
                await userEvent.tab();
                expect(field(key)).toHaveDisplayValue(shown);
                expect(savePreferences).not.toHaveBeenCalled();

                await save(key);
                await waitFor(() => expect(savePreferences).toHaveBeenCalledTimes(1));
                expect(SENT_VALUE[key](savePreferences.mock.calls[0][0])).toBe(cents);
                expect(field(key)).toHaveDisplayValue(shown);
            },
        );

        it('shows the limit while a larger amount is typed, before anything is saved', async () => {
            const { field, type, save } = openSettings('de');

            await type(key, '20000');
            expect(field(key)).toHaveDisplayValue('10000');
            expect(savePreferences).not.toHaveBeenCalled();

            await save(key);
            await waitFor(() => expect(savePreferences).toHaveBeenCalledTimes(1));
            expect(SENT_VALUE[key](savePreferences.mock.calls[0][0])).toBe(1_000_000);
        });

        it('asks which amount 1.234 is and saves nothing until it is answered', async () => {
            const { field, type, save } = openSettings('de');

            await type(key, '1.234');
            await save(key);
            expect(savePreferences).not.toHaveBeenCalled();

            const question = within(screen.getByTestId('amount-choice'));
            await userEvent.click(question.getByText(/^1\.234,00\s\$$/));
            expect(field(key)).toHaveDisplayValue('1234');
            expect(screen.queryByTestId('amount-choice')).toBeNull();
            expect(savePreferences).not.toHaveBeenCalled();

            await save(key);
            await waitFor(() => expect(savePreferences).toHaveBeenCalledTimes(1));
            expect(SENT_VALUE[key](savePreferences.mock.calls[0][0])).toBe(123400);
        });

        it('asks for an amount instead of saving a text without one', async () => {
            const { type, save, texts } = openSettings('en');

            for (const typed of ['$', '€', 'usd', ' ', '.', ',', '-', '-5', 'abc']) {
                await type(key, typed);
                await save(key);
                expect(savePreferences, typed).not.toHaveBeenCalled();
                const message = `${texts.fields[key]}: enter a value from $0 to $10,000`;
                expect(toastError, typed).toHaveBeenLastCalledWith(message);
            }
            expect(toastError).toHaveBeenCalledTimes(9);
        });

        it('steps by one dollar and stays between the limits', async () => {
            const { field, type } = openSettings('de');

            await type(key, '25{ArrowUp}');
            expect(field(key)).toHaveDisplayValue('26');
            await type(key, '0{ArrowDown}');
            expect(field(key)).toHaveDisplayValue('0');
            await type(key, '10000{ArrowUp}');
            expect(field(key)).toHaveDisplayValue('10000');
        });
    });

    it('saves a cap above the limit unchanged when nobody typed there', async () => {
        const { field, save } = openSettings('en', { accountWideMonthlyCapCents: '2000000' });

        await userEvent.click(field('accountWideMonthlyCap'));
        await save('accountWideMonthlyCap');

        await waitFor(() => expect(savePreferences).toHaveBeenCalledTimes(1));
        expect(savePreferences.mock.calls[0][0].accountWideMonthlyCapCents).toBe('2000000');
    });

    it('keeps a typed amount while the page refreshes and shows a newly stored one', async () => {
        const { field, type, rerender } = openSettings('de');

        await type('maxBudgetPerRun', '12,5');
        rerender(page('de', structuredClone(PREFERENCES)));
        expect(field('maxBudgetPerRun')).toHaveDisplayValue('12,5');

        const guardrails = { ...PREFERENCES.guardrails, maxBudgetCentsPerRun: 750 };
        rerender(page('de', { ...PREFERENCES, guardrails }));
        expect(field('maxBudgetPerRun')).toHaveDisplayValue('7,50');
    });

    it.each([
        ['de', '1,5', '1,5', 1.5],
        ['de', '1.5', '1,5', 1.5],
        ['en', '1,5', '1.5', 1.5],
        ['en', '3.25', '3.25', 3.25],
        ['de', '4', '4', 4],
        ['de', '5', '4', 4],
        ['de', '0', '1', 1],
    ])(
        'on a %s page takes the factor %s, shows %s and saves it',
        async (locale, typed, shown, factor) => {
            const { field, type, save } = openSettings(locale);

            await type('exponentialBackoffFactor', typed);
            expect(field('exponentialBackoffFactor')).toHaveDisplayValue(
                typed.length > 1 ? typed : shown,
            );
            await save('exponentialBackoffFactor');

            await waitFor(() => expect(savePreferences).toHaveBeenCalledTimes(1));
            expect(savePreferences.mock.calls[0][0].exponentialBackoffFactor).toBe(factor);
            expect(field('exponentialBackoffFactor')).toHaveDisplayValue(shown);
        },
    );

    it('steps the factor by a tenth and asks for one when the field is empty', async () => {
        const { field, type, save, texts } = openSettings('de');

        await userEvent.type(field('exponentialBackoffFactor'), '{ArrowUp}');
        expect(field('exponentialBackoffFactor')).toHaveDisplayValue('2,1');

        await type('exponentialBackoffFactor', ' ');
        await save('exponentialBackoffFactor');
        expect(savePreferences).not.toHaveBeenCalled();
        const label = texts.fields.exponentialBackoffFactor;
        const message = `${label}: Geben Sie einen Wert von 1 bis 4 ein`;
        expect(toastError).toHaveBeenCalledWith(message);
    });
});

/** The page asks for the stored settings every few seconds. */
describe('WorkAgentSettings while the page refreshes', () => {
    const NUMBERS = [
        ['maxWorksPerRun', '4'],
        ['maxItemsPerWork', '20'],
        ['autoGenerateCadenceMinutes', '120'],
        ['autoGenerateBatchSize', '7'],
        ['autoBuildThrottlePerDay', '8'],
        ['missionDefaultOutstandingCap', '9'],
        ['maxAutoRetries', '4'],
        ['backoffSeconds', '90'],
    ];
    const SWITCHES = [
        'enabled',
        'autoApproveLowImpact',
        'dailySuggestions',
        'dryRunByDefault',
        'confirmBeforeCreate',
        'confirmBeforeDelete',
        'dryRunThisGoal',
        'accountWideCapEnabled',
        'accountWideAllowOverage',
    ];

    function openControls() {
        const view = render(page('en', PREFERENCES));
        const { fields, actions } = (localeMessages('en') as any).dashboard.settings.workAgent;
        const control = (key: string) => screen.getByLabelText<HTMLInputElement>(fields[key]);
        const set = (key: string, value: string) =>
            fireEvent.change(control(key), { target: { value } });
        const refresh = (changes: Partial<WorkAgentPreferences> = {}) =>
            view.rerender(page('en', { ...structuredClone(PREFERENCES), ...changes }));
        return { actions, control, set, refresh };
    }

    beforeEach(() => savePreferences.mockReset());
    afterEach(cleanup);

    it.each(NUMBERS)('keeps the number typed for %s', (key, typed) => {
        const { control, set, refresh } = openControls();

        set(key, typed);
        refresh();

        expect(control(key)).toHaveDisplayValue(typed);
    });

    it.each(SWITCHES)('keeps the switch %s', async (key) => {
        const { control, refresh } = openControls();
        const wasOn = control(key).checked;

        await userEvent.click(control(key));
        refresh();

        expect(control(key).checked).toBe(!wasOn);
    });

    it('shows what was stored elsewhere in the fields nobody touched', () => {
        const { control, set, refresh } = openControls();
        set('maxWorksPerRun', '4');

        const guardrails = { ...PREFERENCES.guardrails, maxItemsPerWork: 30 };
        refresh({ guardrails, enabled: false, autoGenerateBatchSize: 12, backoffSeconds: 300 });

        expect(control('maxWorksPerRun')).toHaveDisplayValue('4');
        expect(control('maxItemsPerWork')).toHaveDisplayValue('30');
        expect(control('enabled')).not.toBeChecked();
        expect(control('autoGenerateBatchSize')).toHaveDisplayValue('12');
        expect(control('backoffSeconds')).toHaveDisplayValue('300');
    });

    it('keeps the entries of the other sections when one section is saved', async () => {
        const { actions, control, set } = openControls();
        savePreferences.mockResolvedValue({ ...PREFERENCES, autoGenerateBatchSize: 7 });
        set('maxWorksPerRun', '4');
        set('autoGenerateBatchSize', '7');

        const section = control('autoGenerateBatchSize').closest('section') as HTMLElement;
        const saveButton = within(section).getByRole('button', { name: actions.saveSection });
        await userEvent.click(saveButton);

        await waitFor(() => expect(savePreferences).toHaveBeenCalledTimes(1));
        expect(control('maxWorksPerRun')).toHaveDisplayValue('4');
        expect(control('autoGenerateBatchSize')).toHaveDisplayValue('7');
    });

    it('shows the stored settings once they are saved, and follows them again', async () => {
        const { actions, control, set, refresh } = openControls();
        const guardrails = { ...PREFERENCES.guardrails, maxWorksPerRun: 3 };
        savePreferences.mockResolvedValue({ ...PREFERENCES, guardrails });
        set('maxWorksPerRun', '4');

        await userEvent.click(screen.getByRole('button', { name: actions.saveSettings }));
        await waitFor(() => expect(control('maxWorksPerRun')).toHaveDisplayValue('3'));

        refresh({ guardrails: { ...guardrails, maxWorksPerRun: 5 } });
        expect(control('maxWorksPerRun')).toHaveDisplayValue('5');
    });
});

describe('WorkAgentSettings build request', () => {
    const TEXT = 'Add a page about the opening hours.';

    function openRequest() {
        const guardrails = { ...PREFERENCES.guardrails, dryRunByDefault: true };
        const view = render(page('en', { ...PREFERENCES, guardrails }));
        const {
            fields,
            actions,
            queue: texts,
        } = (localeMessages('en') as any).dashboard.settings.workAgent;
        const dryRun = screen.getByLabelText(fields.dryRunThisGoal);
        const text = screen.getByPlaceholderText(texts.placeholder);
        const queue = async () => {
            fireEvent.change(text, { target: { value: TEXT } });
            const button = screen.getByRole('button', { name: actions.preparePlan });
            await userEvent.click(button);
        };
        const refresh = () =>
            view.rerender(page('en', { ...PREFERENCES, guardrails: { ...guardrails } }));
        return { dryRun, text, queue, refresh };
    }

    beforeEach(() => {
        queueRequest.mockReset();
    });
    afterEach(cleanup);

    it('goes back to a dry run once a request without one is queued', async () => {
        const { dryRun, text, queue, refresh } = openRequest();
        await userEvent.click(dryRun);

        await queue();
        refresh();
        expect(queueRequest).toHaveBeenLastCalledWith({ instruction: TEXT, dryRun: false });
        expect(text).toHaveDisplayValue('');
        expect(dryRun).toBeChecked();

        await queue();
        expect(queueRequest).toHaveBeenLastCalledWith({ instruction: TEXT, dryRun: true });
    });

    it('keeps the text and the switch when the request fails', async () => {
        queueRequest.mockRejectedValue(new Error('Not now'));
        const { dryRun, text, queue, refresh } = openRequest();
        await userEvent.click(dryRun);

        await queue();
        refresh();

        expect(toastError).toHaveBeenLastCalledWith('Not now');
        expect(text).toHaveDisplayValue(TEXT);
        expect(dryRun).not.toBeChecked();
    });
});
