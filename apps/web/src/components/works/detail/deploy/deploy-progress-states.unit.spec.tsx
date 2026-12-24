import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages, localeNames, rawText } from '@/lib/__tests__/locale-messages';
import { DeployProgressPanel } from './DeployProgressPanel';

const STATE_TEXTS = [
    'initializing',
    'queued',
    'building',
    'ready',
    'error',
    'canceled',
    'timeout',
    'unknown',
];

function stubState(deploymentState: string) {
    const answer = {
        ok: true,
        status: 200,
        json: () =>
            Promise.resolve({
                deploymentState,
                deploymentStartedAt: null,
                website: null,
                deployProvider: 'example-host',
            }),
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer));
}

function renderPanel(locale: string) {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <DeployProgressPanel workId="w1" isDeploying />
        </NextIntlClientProvider>,
    );
}

describe('the state of a deployment', () => {
    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it.each([
        [
            'en',
            'BUILDING',
            'Building',
            'Building your container image and pushing to the registry.',
        ],
        [
            'de',
            'BUILDING',
            'Wird gebaut',
            'Das Container-Image wird gebaut und in die Registry hochgeladen.',
        ],
        ['fr', 'READY', 'Déploiement réussi', 'Votre site web est en ligne.'],
    ])('reads in %s for %s', async (locale, state, title, message) => {
        stubState(state);
        renderPanel(locale);
        expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
        expect(screen.getByText(message)).toBeInTheDocument();
    });

    it.each(['PAUSED', 'constructor'])(
        'is unknown for %s, a state without a text',
        async (state) => {
            stubState(state);
            renderPanel('de');
            expect(
                await screen.findByRole('heading', { name: 'Status unbekannt' }),
            ).toBeInTheDocument();
        },
    );

    it.each(localeNames().filter((locale) => locale !== 'en'))('is translated in %s', (locale) => {
        const root = 'dashboard.workDetail.deploy.progress.states';
        const english = STATE_TEXTS.flatMap((state) => [
            `${root}.${state}.title`,
            `${root}.${state}.message`,
        ]).filter((key) => rawText(locale, key) === rawText('en', key));
        expect(english).toEqual([]);
    });
});
