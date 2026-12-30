import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import messages from '../../../../../messages/en.json';
import type { AppStatusView } from '@/lib/api/app-runtime.types';

vi.mock('@/lib/api/app-runtime-ops.client', () => ({ appRuntimeOpsClient: {} }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));

import { AppHealthCard } from './AppHealthCard';

const WORK_ID = '6f1c1b6e-2f7a-4c55-9a0e-2a1d4c8b9e10';
const HOUR = 3_600_000;

function ago(ms: number): string {
    return new Date(Date.now() - ms).toISOString();
}

function status(over: Partial<AppStatusView> = {}): AppStatusView {
    return {
        state: 'live',
        target: 'your-cluster',
        stale: false,
        observedAt: ago(20_000),
        url: 'https://book.example.com',
        sourceOffer: null,
        currentDeployment: { id: 'd-1', state: 'READY' },
        snapshot: null,
        ...over,
    };
}

function worker(oomKilledAt: string | null): AppStatusView['snapshot'] {
    return {
        observedAt: ago(20_000),
        components: [
            { name: 'web', role: 'web', desired: 2, ready: 2, restarts: 0 },
            { name: 'worker', role: 'worker', desired: 1, ready: 1, restarts: 3, oomKilledAt },
        ],
        jobs: [],
        cron: [],
        isolationEnforced: true,
    };
}

function show(value: AppStatusView | null, canDeploy = true) {
    return render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <AppHealthCard workId={WORK_ID} status={value} canDeploy={canDeploy} />
        </NextIntlClientProvider>,
    );
}

afterEach(cleanup);

describe('AppHealthCard', () => {
    it('shows a live app with its address and when it was checked', () => {
        show(status({ snapshot: worker(null) }));
        expect(screen.getByTestId('app-health-state').textContent).toBe('Live');
        const address = screen.getByTestId('app-health-address');
        expect(address.getAttribute('href')).toBe('https://book.example.com');
        expect(address.textContent).toBe('book.example.com');
        const checked = screen.getByTestId('app-health-checked').textContent;
        expect(checked).toContain('web 2/2');
        expect(checked).toContain('Checked in the last few minutes');
        expect(screen.queryByTestId('app-health-problem')).toBeNull();
        expect(screen.getByText('Open Deploy').getAttribute('href')).toContain('/deploy');
    });

    it('turns red when the app is down, and names the age of an old check', () => {
        show(status({ state: 'down', stale: true, observedAt: ago(12 * 60_000) }));
        expect(screen.getByTestId('app-health-card').className).toContain('border-red-300');
        expect(screen.getByTestId('app-health-problem').textContent).toBe(
            'Your app is not answering.',
        );
        expect(screen.getByTestId('app-health-checked').textContent).toContain(
            'Last checked 12 minutes ago',
        );
    });

    it('says that an unreachable cluster leaves the state unknown', () => {
        show(status({ state: 'unreachable' }));
        expect(screen.getByTestId('app-health-problem').textContent).toContain(
            "can't tell whether the app is up",
        );
        expect(screen.getByTestId('app-health-card').className).not.toContain('border-red-300');
    });

    it('shows a paused app without calling it a problem', () => {
        show(status({ state: 'paused' }));
        expect(screen.getByTestId('app-health-state').textContent).toBe('Paused');
        expect(screen.queryByTestId('app-health-problem')).toBeNull();
    });

    it('shows one line for an app that runs nowhere, and no address', () => {
        show(status({ state: 'not-deployed', observedAt: null, currentDeployment: null }));
        expect(screen.getByTestId('app-health-not-running')).toBeTruthy();
        expect(screen.queryByTestId('app-health-address')).toBeNull();
        expect(screen.queryByTestId('app-health-checked')).toBeNull();
    });

    it('says when the first Deployment is running or has failed', () => {
        show(
            status({ state: 'not-deployed', currentDeployment: { id: 'd-1', state: 'BUILDING' } }),
        );
        expect(screen.getByText('A Deployment is running now.')).toBeTruthy();
        expect(screen.queryByTestId('app-health-not-running')).toBeNull();
        cleanup();
        show(status({ state: 'not-deployed', currentDeployment: { id: 'd-1', state: 'ERROR' } }));
        expect(screen.getByTestId('app-health-deployment-failed')).toBeTruthy();
    });

    it('names a component that ran out of memory only within 24 hours', () => {
        show(status({ snapshot: worker(ago(3 * HOUR)) }));
        expect(screen.getByTestId('app-health-out-of-memory').textContent).toContain('worker');
        cleanup();
        show(status({ snapshot: worker(ago(25 * HOUR)) }));
        expect(screen.queryByTestId('app-health-out-of-memory')).toBeNull();
    });

    it('offers Source only when the answer carries it', () => {
        show(status());
        expect(screen.queryByTestId('app-health-source')).toBeNull();
        cleanup();
        show(status({ sourceOffer: { url: 'https://example.com/acme/app/tree/abc' } }));
        expect(screen.getByTestId('app-health-source').getAttribute('href')).toBe(
            'https://example.com/acme/app/tree/abc',
        );
    });

    it('says calmly that the status could not be read', () => {
        show(null);
        const card = screen.getByTestId('app-health-card');
        expect(card.textContent).toContain("The app's status couldn't be read.");
        expect(card.className).not.toContain('red');
    });

    it('keeps the Deploy link from a viewer, whose Deploy tab does not exist', () => {
        show(status(), false);
        expect(screen.queryByText('Open Deploy')).toBeNull();
        expect(screen.getByTestId('app-health-address')).toBeTruthy();
    });
});
