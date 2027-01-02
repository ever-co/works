import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const page = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, vars?: Record<string, unknown>) =>
        vars ? `${key}:${JSON.stringify(vars)}` : key,
    useLocale: () => page.locale,
}));

const toastSuccess = vi.fn();
const toastError = vi.fn();
const toastWarning = vi.fn();
vi.mock('sonner', () => ({
    toast: {
        success: (...args: unknown[]) => toastSuccess(...args),
        error: (...args: unknown[]) => toastError(...args),
        warning: (...args: unknown[]) => toastWarning(...args),
    },
}));

const push = vi.fn();
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push, refresh: vi.fn() }),
    Link: ({ children }: { children?: React.ReactNode }) => <a>{children}</a>,
}));

const createCampaignWork = vi.fn();
vi.mock('@/app/actions/dashboard/works', () => ({
    createCampaignWork: (...args: unknown[]) => createCampaignWork(...args),
}));

import CampaignFormClient, { parseChannels } from './campaign-form-client';

const OK = {
    success: true,
    campaign: {
        work: { id: 'w1', slug: 'q3-launch', name: 'Q3 launch', kind: 'campaign' },
        goal: { id: 'g1', title: 'Q3 launch', metricId: 'conversions', targetValue: 25 },
        agents: [],
        tasks: [],
        pipeline: { id: 'gtm-pipeline', applied: true },
    },
};

/**
 * "Start a campaign" — the activation surface for the `campaign` Work
 * kind. One brief in; the API provisions Work + Goal + Agents + Tasks +
 * pipeline preference atomically.
 */
describe('CampaignFormClient', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        createCampaignWork.mockResolvedValue(OK);
        page.locale = 'en';
    });

    it('lists what activation provisions so the brief is not a black box', () => {
        render(<CampaignFormClient />);
        const form = screen.getByTestId('campaign-brief-form');

        for (const key of ['work', 'goal', 'agents', 'tasks', 'pipeline']) {
            expect(form.textContent).toContain(`provisions.${key}`);
        }
    });

    it('keeps submit disabled until both name and objective are filled', async () => {
        const user = userEvent.setup();
        render(<CampaignFormClient />);

        const submit = screen.getByTestId('campaign-submit') as HTMLButtonElement;
        expect(submit.disabled).toBe(true);

        await user.type(screen.getByLabelText('nameLabel'), 'Q3 launch');
        expect((screen.getByTestId('campaign-submit') as HTMLButtonElement).disabled).toBe(true);

        await user.type(screen.getByLabelText('objectiveLabel'), 'Book 25 demos');
        expect((screen.getByTestId('campaign-submit') as HTMLButtonElement).disabled).toBe(false);
    });

    it('submits the brief, then routes to the new campaign Work', async () => {
        const user = userEvent.setup();
        render(<CampaignFormClient />);

        await user.type(screen.getByLabelText('nameLabel'), 'Q3 launch');
        await user.type(screen.getByLabelText('objectiveLabel'), 'Book 25 demos');
        await user.type(screen.getByLabelText('targetLabel'), '25');
        await user.type(screen.getByLabelText('targetUnitPlaceholder'), 'demos');
        await user.type(screen.getByLabelText('channelsLabel'), 'email, LinkedIn, email');
        await user.click(screen.getByTestId('campaign-submit'));

        expect(createCampaignWork).toHaveBeenCalledWith({
            name: 'Q3 launch',
            objective: 'Book 25 demos',
            target: { value: 25, unit: 'demos' },
            // Comma-separated, trimmed, de-duplicated.
            channels: ['email', 'LinkedIn'],
        });
        expect(toastSuccess).toHaveBeenCalledWith('success:{"name":"Q3 launch"}');
        expect(push).toHaveBeenCalledWith('/works/w1');
    });

    describe('the target value', () => {
        const submitTarget = async (locale: string, typed: string) => {
            page.locale = locale;
            const user = userEvent.setup();
            render(<CampaignFormClient />);
            await user.type(screen.getByLabelText('nameLabel'), 'Q3 launch');
            await user.type(screen.getByLabelText('objectiveLabel'), 'Book demos');
            await user.type(screen.getByLabelText('targetLabel'), typed);
            await user.click(screen.getByTestId('campaign-submit'));
            return user;
        };

        it.each([
            ['en', '25', 25],
            ['en', '1,234', 1234],
            ['de', '1.234', 1234],
            ['de', '1.234,00', 1234],
            ['fr', '1 234', 1234],
        ])('is read on a %s page typed as %s', async (locale, typed, value) => {
            await submitTarget(locale, typed);
            expect(createCampaignWork).toHaveBeenCalledWith(
                expect.objectContaining({ target: { value } }),
            );
        });

        it.each([
            ['de', '12,5'],
            ['en', '1.234'],
            ['en', '0'],
            ['en', '-3'],
            ['en', '12k'],
        ])('is refused on a %s page typed as %s, with a message', async (locale, typed) => {
            const user = await submitTarget(locale, typed);
            const field = screen.getByLabelText('targetLabel');
            expect(createCampaignWork).not.toHaveBeenCalled();
            expect(screen.getByRole('alert')).toHaveTextContent('targetInvalid');
            expect(field).toHaveFocus();
            expect(field).toHaveAccessibleDescription('targetInvalid');

            await user.clear(field);
            expect(screen.queryByRole('alert')).toBeNull();
        });

        it('counts by one and stays at 1', () => {
            render(<CampaignFormClient />);
            const field = screen.getByLabelText('targetLabel');
            fireEvent.keyDown(field, { key: 'ArrowUp' });
            expect(field).toHaveDisplayValue('1');
            fireEvent.keyDown(field, { key: 'ArrowDown' });
            expect(field).toHaveDisplayValue('1');
        });
    });

    it('omits the target entirely when no positive value was entered', async () => {
        const user = userEvent.setup();
        render(<CampaignFormClient />);

        await user.type(screen.getByLabelText('nameLabel'), 'Q3 launch');
        await user.type(screen.getByLabelText('objectiveLabel'), 'Book demos');
        await user.click(screen.getByTestId('campaign-submit'));

        expect(createCampaignWork.mock.calls[0][0].target).toBeUndefined();
    });

    it('warns (but still navigates) when the pipeline preference could not be pinned', async () => {
        const user = userEvent.setup();
        createCampaignWork.mockResolvedValue({
            ...OK,
            campaign: {
                ...OK.campaign,
                pipeline: { id: 'gtm-pipeline', applied: false, reason: 'plugin not found' },
            },
        });
        render(<CampaignFormClient />);

        await user.type(screen.getByLabelText('nameLabel'), 'Q3 launch');
        await user.type(screen.getByLabelText('objectiveLabel'), 'Book demos');
        await user.click(screen.getByTestId('campaign-submit'));

        expect(toastWarning).toHaveBeenCalledWith('pipelineNotPinned');
        expect(push).toHaveBeenCalledWith('/works/w1');
    });

    it('surfaces an activation failure and stays on the form', async () => {
        const user = userEvent.setup();
        createCampaignWork.mockResolvedValue({ success: false, error: 'slug already taken' });
        render(<CampaignFormClient />);

        await user.type(screen.getByLabelText('nameLabel'), 'Q3 launch');
        await user.type(screen.getByLabelText('objectiveLabel'), 'Book demos');
        await user.click(screen.getByTestId('campaign-submit'));

        expect(toastError).toHaveBeenCalledWith('slug already taken');
        expect(push).not.toHaveBeenCalled();
    });

    it('keeps the brief when the connection is lost on Start', async () => {
        const user = userEvent.setup();
        createCampaignWork.mockRejectedValue(new TypeError('Failed to fetch'));
        render(<CampaignFormClient />);

        await user.type(screen.getByLabelText('nameLabel'), 'Q3 launch');
        await user.type(screen.getByLabelText('objectiveLabel'), 'Book demos');
        await user.click(screen.getByTestId('campaign-submit'));

        expect(toastError).toHaveBeenCalledWith('noAnswerToChange');
        expect(screen.getByLabelText('nameLabel')).toHaveValue('Q3 launch');
        expect(screen.getByLabelText('objectiveLabel')).toHaveValue('Book demos');
        expect(screen.getByTestId('campaign-submit')).toBeEnabled();
    });
});

describe('parseChannels', () => {
    it('trims, drops blanks and de-duplicates case-insensitively', () => {
        expect(parseChannels(' email , LinkedIn ,, email,')).toEqual(['email', 'LinkedIn']);
    });

    it('caps the list at ten channels', () => {
        const many = Array.from({ length: 15 }, (_, i) => `ch${i}`).join(',');
        expect(parseChannels(many)).toHaveLength(10);
    });
});
