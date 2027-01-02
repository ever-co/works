import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OnboardingStateResponse } from '@ever-works/contracts/api';

const { getWorkStats, getState, pendingNotice } = vi.hoisted(() => ({
    getWorkStats: vi.fn(),
    getState: vi.fn(),
    pendingNotice: vi.fn(),
}));

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'en' }));
vi.mock('@/i18n/navigation', () => ({ redirect: vi.fn() }));
vi.mock('./layout-client', () => ({ DashboardLayoutClient: () => null }));
vi.mock('@/components/time-zone/SavedTimeZone', () => ({ SavedTimeZone: () => null }));
vi.mock('@/lib/auth', () => ({ getAuthFromCookie: async () => ({ id: 'user-1' }) }));
vi.mock('@/lib/feature-flags/app-launcher', () => ({ isAppLauncherEnabled: async () => false }));
vi.mock('@/lib/api', () => ({
    authAPI: { getFreshProfile: async () => null },
    versionAPI: { get: async () => null },
}));
vi.mock('@/lib/api/health', () => ({ healthAPI: { getJobRuntimeConfigured: async () => null } }));
vi.mock('@/lib/api/ever-connect', () => ({
    everConnectAPI: { licenceSummaryIfAvailable: async () => null },
}));
vi.mock('@/app/actions/dashboard/works', () => ({ getWorkStats }));
vi.mock('@/lib/api/plugins', () => ({
    pluginsAPI: { list: async () => ({ plugins: [], total: 0 }) },
}));
vi.mock('@/lib/api/onboarding', () => ({
    onboardingAPI: { getState, getCatalog: async () => ({}) },
}));
vi.mock('@/lib/api/changelog', () => ({ changelogAPI: { unreadCount: async () => null } }));
vi.mock('@/lib/api/terms', () => ({ termsAPI: { pendingNotice } }));
vi.mock('@/lib/demo/demo-strip', () => ({ buildDemoStrip: async () => null }));
vi.mock('@/lib/anonymous/save-account-strip', () => ({ buildSaveAccountStrip: async () => null }));
vi.mock('@/lib/fleet-flags', () => ({
    isFleetActionsRunnersEnabled: () => false,
    isFleetCloudEnabled: () => false,
    isFleetUsageScanEnabled: () => false,
    isFleetHubEnabled: () => false,
    isFleetMachineFactsEnabled: () => false,
    isFleetVirtualEnabled: () => false,
}));

import {
    offersSetupWizard,
    opensSetupWizard,
} from '@/components/onboarding/setup-wizard-visibility';
import DashboardLayout from './layout';

interface ShellProps {
    onboardingTotalWorks: number | null;
    initialOnboardingState: OnboardingStateResponse | null;
    termsNotice: unknown;
}

const NEVER_CLOSED = { dismissedAt: null, completedAt: null };
const CLOSED = { dismissedAt: '2026-12-01T09:00:00.000Z', completedAt: null };

/** What the shell of the dashboard does with the setup wizard for the answers of the API. */
async function setupWizard() {
    const shell = (await DashboardLayout({ children: null })) as ReactElement<ShellProps>;
    const { onboardingTotalWorks, initialOnboardingState } = shell.props;
    const facts = {
        totalWorks: onboardingTotalWorks,
        isOnboardingRead: initialOnboardingState !== null,
        onboarding: initialOnboardingState ?? NEVER_CLOSED,
    };
    return { opens: opensSetupWizard(facts), isOffered: offersSetupWizard(facts) };
}

describe('the setup wizard over the dashboard', () => {
    beforeEach(() => {
        getWorkStats.mockReset().mockResolvedValue({ success: true, totalWorks: 0 });
        getState.mockReset().mockResolvedValue(NEVER_CLOSED);
    });

    it('opens for a person without a Work who never closed it', async () => {
        expect(await setupWizard()).toEqual({ opens: true, isOffered: false });
    });

    it('stays closed for a person with five Works', async () => {
        getWorkStats.mockResolvedValue({ success: true, totalWorks: 5 });

        expect(await setupWizard()).toEqual({ opens: false, isOffered: false });
    });

    it('stays closed when the Works could not be counted', async () => {
        getWorkStats.mockResolvedValue({ success: false, totalWorks: 0 });
        expect(await setupWizard()).toEqual({ opens: false, isOffered: false });

        getWorkStats.mockRejectedValue(new Error('timeout'));
        expect(await setupWizard()).toEqual({ opens: false, isOffered: false });
    });

    it('stays closed when it is not known whether the person closed it before', async () => {
        getState.mockRejectedValue(new Error('timeout'));

        expect(await setupWizard()).toEqual({ opens: false, isOffered: false });
    });

    it('is offered in the header after it was closed, for a person known to have no Work', async () => {
        getState.mockResolvedValue(CLOSED);
        expect(await setupWizard()).toEqual({ opens: false, isOffered: true });

        getWorkStats.mockResolvedValue({ success: false, totalWorks: 0 });
        expect(await setupWizard()).toEqual({ opens: false, isOffered: false });
    });
});

describe('the notice about new Terms', () => {
    it('reaches the shell, asked for in the language of the page', async () => {
        const notice = { documentId: 'tos:ever-works', version: '1.2.0' };
        pendingNotice.mockReset().mockResolvedValue(notice);

        const shell = (await DashboardLayout({ children: null })) as ReactElement<ShellProps>;

        expect(pendingNotice).toHaveBeenCalledWith('en');
        expect(shell.props.termsNotice).toBe(notice);
    });
});
