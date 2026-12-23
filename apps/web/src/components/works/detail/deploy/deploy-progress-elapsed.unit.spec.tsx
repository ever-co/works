import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { DeployProgressPanel } from './DeployProgressPanel';

function deploymentStarted(secondsAgo: number) {
    return {
        ok: true,
        status: 200,
        json: () =>
            Promise.resolve({
                deploymentState: 'BUILDING',
                deploymentStartedAt: new Date(Date.now() - secondsAgo * 1000).toISOString(),
                website: null,
                deployProvider: 'example-host',
            }),
    };
}

describe('the time a deployment has been running', () => {
    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it.each([
        ['en', /^1m 3\ds$/],
        ['de', /^1 Min\. 3\d Sek\.$/],
    ])('reads in %s', async (locale, text) => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(deploymentStarted(92)));

        render(
            <NextIntlClientProvider
                locale={locale}
                messages={localeMessages(locale)}
                timeZone="UTC"
            >
                <DeployProgressPanel workId="w1" isDeploying />
            </NextIntlClientProvider>,
        );

        expect(await screen.findByText(text)).toBeInTheDocument();
    });
});
