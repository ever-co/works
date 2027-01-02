import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkAgentPreferences } from '@/lib/api/work-agent';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const { savePreferences, toastError } = vi.hoisted(() => ({
    savePreferences: vi.fn(),
    toastError: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/app/actions/settings/work-agent', () => ({
    cancelWorkBuildRequestAction: vi.fn(),
    createWorkBuildRequestAction: vi.fn(),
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
        maxWorksPerRun: 5,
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
    maxAutoRetries: 1,
    backoffSeconds: 60,
    exponentialBackoffFactor: 2,
    accountWideMonthlyCapCents: null,
    accountWideAllowOverage: false,
};

const { common, dashboard } = localeMessages('de') as any;
const texts = dashboard.settings.workAgent;
const fieldOf = (key: string) => screen.getByLabelText(texts.fields[key]);

function typeInto(key: string, text: string) {
    fireEvent.change(fieldOf(key), { target: { value: text } });
    fireEvent.blur(fieldOf(key));
    return fieldOf(key);
}

function press(key: string, action: 'save' | 'useDefault') {
    const names = [texts.actions.saveSettings, texts.actions.saveSection];
    if (action === 'useDefault') names.splice(0, 2, texts.actions.useDefault);
    const section = within(fieldOf(key).closest('section') as HTMLElement);
    const button = section
        .getAllByRole('button')
        .find((candidate) => names.includes(candidate.textContent ?? ''));
    fireEvent.click(button!);
}

/** Clicks the step button of a field with the mouse. */
function clickStep(key: string, direction: 'increment' | 'decrement') {
    const field = within(fieldOf(key).parentElement as HTMLElement);
    fireEvent.mouseDown(field.getByRole('button', { name: common.ui[direction] }));
}

/** Each field with the setting it is saved as, and its smallest and largest number. */
const FIELDS = [
    ['maxWorksPerRun', 'maxWorksPerRun', 1, 25],
    ['maxItemsPerWork', 'maxItemsPerWork', 1, 500],
    ['autoGenerateBatchSize', 'autoGenerateBatchSize', 1, 20],
    ['autoBuildThrottlePerDay', 'autoBuildThrottlePerDay', 0, 1000],
    ['missionDefaultOutstandingCap', 'missionDefaultOutstandingCap', -1, 1000],
    ['maxAutoRetries', 'maxAutoRetries', 0, 5],
    ['backoffSeconds', 'backoffSeconds', 10, 3600],
] as const;

describe('WorkAgentSettings, the whole numbers on a German page', () => {
    beforeEach(() => {
        savePreferences.mockReset();
        savePreferences.mockResolvedValue(PREFERENCES);
        toastError.mockReset();
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
                <WorkAgentSettings
                    preferences={PREFERENCES}
                    buildRequests={[]}
                    activeRun={null}
                    logs={[]}
                />
            </NextIntlClientProvider>,
        );
    });

    it.each([
        ['autoBuildThrottlePerDay', '1.000', { autoBuildThrottlePerDay: 1000 }],
        ['missionDefaultOutstandingCap', '1.000', { missionDefaultOutstandingCap: 1000 }],
        ['backoffSeconds', '1.200', { backoffSeconds: 1200 }],
        ['autoGenerateCadenceMinutes', '1.440', { autoGenerateCadence: '*/1440 * * * *' }],
    ])('takes %s written as %s', async (key, typed, sent) => {
        expect(typeInto(key, typed)).toHaveDisplayValue(typed.replace('.', ''));
        press(key, 'save');
        await waitFor(() =>
            expect(savePreferences).toHaveBeenCalledWith(expect.objectContaining(sent)),
        );
    });

    it.each(FIELDS)('shows the limits of %s before they are saved', async (key, sent, min, max) => {
        expect(typeInto(key, String(min - 1))).toHaveDisplayValue(String(min));
        expect(typeInto(key, '9999')).toHaveDisplayValue(String(max));
        expect(savePreferences).not.toHaveBeenCalled();
        press(key, 'save');
        await waitFor(() =>
            expect(savePreferences).toHaveBeenCalledWith(expect.objectContaining({ [sent]: max })),
        );
    });

    it.each(FIELDS)('asks for a whole number instead of changing "1,5" in %s', (key) => {
        for (const typed of ['1,5', '']) {
            expect(typeInto(key, typed)).toHaveDisplayValue(typed);
            press(key, 'save');
        }
        expect(savePreferences).not.toHaveBeenCalled();
        const message = `Geben Sie eine ganze Zahl ein: ${texts.fields[key]}`;
        expect(toastError.mock.calls).toEqual([[message], [message]]);
    });

    it.each([
        ['maxWorksPerRun', '6', '5'],
        ['maxItemsPerWork', '11', '10'],
        ['maxBudgetPerRun', '26', '25'],
        ['approvalThreshold', '11', '10'],
        ['autoGenerateCadenceMinutes', '61', '60'],
        ['autoGenerateBatchSize', '4', '3'],
        ['autoBuildThrottlePerDay', '51', '50'],
        ['missionDefaultOutstandingCap', '21', '20'],
        ['maxAutoRetries', '2', '1'],
        ['backoffSeconds', '61', '60'],
        ['exponentialBackoffFactor', '2,1', '2'],
    ])('steps %s with the mouse', (key, more, less) => {
        clickStep(key, 'increment');
        expect(fieldOf(key)).toHaveDisplayValue(more);
        clickStep(key, 'decrement');
        expect(fieldOf(key)).toHaveDisplayValue(less);
    });

    it('goes back to the default while a field holds no number', async () => {
        typeInto('backoffSeconds', '1,5');
        press('backoffSeconds', 'useDefault');
        await waitFor(() => expect(savePreferences).toHaveBeenCalledTimes(1));
        expect(savePreferences.mock.calls[0][0]).toMatchObject({ backoffSeconds: 60 });
        await waitFor(() => expect(fieldOf('backoffSeconds')).toHaveDisplayValue('60'));
    });
});
