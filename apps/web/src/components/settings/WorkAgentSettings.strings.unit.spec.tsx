import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { WorkAgentPreferences, WorkBuildRequest } from '@/lib/api/work-agent';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { WorkAgentSettings } from './WorkAgentSettings';

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/app/actions/server-answers', () => ({ serverAnswersAction: vi.fn() }));
vi.mock('@/app/actions/settings/work-agent', () => ({
    cancelWorkBuildRequestAction: vi.fn(),
    createWorkBuildRequestAction: vi.fn(),
    updateWorkAgentPreferencesAction: vi.fn(),
}));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));

const PREFERENCES: WorkAgentPreferences = {
    enabled: true,
    autoApproveLowImpact: false,
    dailySuggestionsEnabled: false,
    guardrails: {
        maxWorksPerRun: 1,
        maxItemsPerWork: 10,
        maxBudgetCentsPerRun: 500,
        requireApprovalBeforeCreate: true,
        requireApprovalBeforeDelete: true,
        requireApprovalAboveBudgetCents: 100,
        dryRunByDefault: false,
    },
    autoGenerateCadence: null,
    autoGenerateBatchSize: null,
    autoBuildThrottlePerDay: null,
    missionDefaultOutstandingCap: null,
    maxAutoRetries: 0,
    backoffSeconds: 60,
    exponentialBackoffFactor: 2,
    accountWideMonthlyCapCents: null,
    accountWideAllowOverage: false,
};

const WAITING_REQUEST: WorkBuildRequest = {
    id: 'request-1',
    instruction: 'Build a list of city parks',
    status: 'waiting-for-approval',
    source: 'user',
    dryRun: false,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
};

describe('WorkAgentSettings build queue', () => {
    afterEach(cleanup);

    it('shows the status of a build request in the language of the page', () => {
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
                <WorkAgentSettings
                    preferences={PREFERENCES}
                    buildRequests={[WAITING_REQUEST]}
                    activeRun={null}
                    logs={[]}
                />
            </NextIntlClientProvider>,
        );

        expect(screen.getByText('Build a list of city parks')).toBeInTheDocument();
        expect(screen.getByText('Wartet auf Genehmigung')).toBeInTheDocument();
    });
});
