import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import messages from '../../../../../messages/en.json';

const { getAppStatus } = vi.hoisted(() => ({ getAppStatus: vi.fn() }));

vi.mock('@/lib/api/app-runtime', () => ({ appRuntimeAPI: { getAppStatus } }));
vi.mock('@/lib/api/app-runtime-ops.client', () => ({ appRuntimeOpsClient: {} }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ href, children }: { href: string; children: ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));

import { AppHealthRead, AppHealthSection, readAppRuntimeState } from './AppHealthSection';

function withIntl(node: ReactNode) {
    return (
        <NextIntlClientProvider locale="en" messages={messages}>
            {node}
        </NextIntlClientProvider>
    );
}

beforeEach(() => {
    getAppStatus.mockReset();
});

afterEach(cleanup);

describe('AppHealthSection', () => {
    it('holds the place of the card while the status is still being read', () => {
        getAppStatus.mockReturnValue(new Promise(() => undefined));
        const html = renderToString(withIntl(<AppHealthSection workId="w1" canDeploy />));
        expect(html).toContain('app-health-loading');
        expect(html).toContain('App status');
        expect(html).not.toContain('app-health-card');
    });

    it('says in the card that the status could not be read', async () => {
        getAppStatus.mockRejectedValue(new Error('down'));
        render(withIntl(await AppHealthRead({ workId: 'w1', canDeploy: true })));
        expect(getAppStatus).toHaveBeenCalledWith('w1');
        expect(screen.getByTestId('app-health-card').textContent).toContain(
            "The app's status couldn't be read.",
        );
    });

    it('gives the tile of the Overview the same state', async () => {
        getAppStatus.mockResolvedValue({ state: 'live' });
        await expect(readAppRuntimeState('w1')).resolves.toBe('live');

        getAppStatus.mockRejectedValue(new Error('down'));
        await expect(readAppRuntimeState('w1')).resolves.toBeNull();
    });
});
