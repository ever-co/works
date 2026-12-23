import React from 'react';
import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeNames, readLocaleBundle } from '@/lib/__tests__/locale-messages';
import { usePromptExamples, type PromptExampleKind } from './use-prompt-examples';

function examplesIn(locale: string, kind: PromptExampleKind) {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <NextIntlClientProvider
            locale={locale}
            messages={readLocaleBundle(locale)}
            timeZone="UTC"
            onError={(error) => {
                throw error;
            }}
        >
            {children}
        </NextIntlClientProvider>
    );
    return renderHook(() => usePromptExamples(kind), { wrapper }).result.current;
}

describe('usePromptExamples', () => {
    it('types the examples out in the language of the page', () => {
        const { placeholderExamples } = examplesIn('de', 'company');

        expect(placeholderExamples).toHaveLength(4);
        expect(placeholderExamples[0]).toBe(
            'z. B. „Acme Inc. — eine Organisation für unsere Beratung“',
        );
    });

    it('hands over the bare sentence of the picked kind', () => {
        const { promptFor } = examplesIn('en', 'mission');

        expect(promptFor('directory')).toBe(
            'Directory of AI coding assistants with reviews, pricing tiers, and editor compatibility',
        );
    });

    it('keeps angle brackets in an example', () => {
        const { placeholderExamples } = examplesIn('en', 'landing-page');

        expect(placeholderExamples.at(-1)).toContain('us vs. <competitor> with');
    });

    it('shows the gap for the competitor as text on the German page', () => {
        const { placeholderExamples } = examplesIn('de', 'landing-page');

        expect(placeholderExamples.at(-1)).toContain('wir gegen <Mitbewerber> mit');
    });

    it.each(localeNames())('leaves one gap for the competitor in %s', (locale) => {
        const { placeholderExamples } = examplesIn(locale, 'landing-page');

        expect(placeholderExamples.at(-1)?.match(/<[^<>]+>/g)).toHaveLength(1);
    });
});
