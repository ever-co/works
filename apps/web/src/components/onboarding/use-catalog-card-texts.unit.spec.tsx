import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { OnboardingCard } from '@ever-works/contracts/api';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import messages from '../../../messages/en.json';
import { useCatalogCardTexts } from './use-catalog-card-texts';

function cardTexts(locale: string) {
    const wrapper = ({ children }: { children: ReactNode }) => (
        <NextIntlClientProvider locale={locale} timeZone="UTC" messages={localeMessages(locale)}>
            {children}
        </NextIntlClientProvider>
    );
    return renderHook(() => useCatalogCardTexts(), { wrapper }).result.current;
}

function card(overrides: Partial<OnboardingCard<string>>): OnboardingCard<string> {
    return {
        choice: 'user-github',
        title: 'Your GitHub',
        description: 'Push Work repos to your own GitHub account or org.',
        default: false,
        available: true,
        badges: [],
        ...overrides,
    };
}

describe('the choice cards of the setup wizard', () => {
    it('are shown in the language of the page', () => {
        const [shown] = cardTexts('de')('storage', [card({})]);

        expect(shown.title).toBe('Ihr GitHub');
        expect(shown.description).toContain('GitHub-Konto');
        expect(shown.choice).toBe('user-github');
    });

    it('keep the API text for a choice the web does not know', () => {
        const added = card({ choice: 'new-host', title: 'New host', description: 'A new place.' });

        expect(cardTexts('de')('storage', [added])).toEqual([added]);
    });

    it('say that a choice is planned while the API reports it as not available', () => {
        const managed = { choice: 'ever-works-git', title: 'Ever Works Git' };
        const [open] = cardTexts('en')('storage', [card({ ...managed, available: true })]);
        const [planned] = cardTexts('en')('storage', [card({ ...managed, available: false })]);

        expect(open.description).toBe('Push your Work repos to a managed Ever Works GitHub org.');
        expect(planned.description).toMatch(/^Coming soon/);
    });

    it('take the number of active Works from the API text', () => {
        const hosted = card({
            choice: 'ever-works',
            title: 'Ever Works',
            description:
                'Deploy to the Ever Works tenant cluster (up to 7 active Works per account).',
        });
        const [shown] = cardTexts('de')('deploy', [hosted]);

        expect(shown.description).toContain('7');
        expect(shown.description).not.toBe(hosted.description);
        expect(cardTexts('en')('deploy', [hosted])).toEqual([hosted]);
    });

    it('keep the API text when it names no number of active Works', () => {
        const hosted = card({
            choice: 'ever-works',
            title: 'Ever Works',
            description: 'No limit.',
        });

        expect(cardTexts('de')('deploy', [hosted])[0].description).toBe('No limit.');
    });

    it('have the English texts the API sends, so a changed text is translated again', () => {
        const apiCatalog = readFileSync(
            join(process.cwd(), '../api/src/onboarding/onboarding-catalog.service.ts'),
            'utf8',
        );
        const buckets = Object.values(messages.onboarding.setup.cards);
        const texts = buckets.flatMap((bucket) =>
            Object.values(bucket).flatMap((texts) => Object.values(texts) as string[]),
        );
        const plainTexts = texts.filter((text) => !text.includes('{'));

        expect(plainTexts.filter((text) => !apiCatalog.includes(text))).toEqual([]);
    });
});
