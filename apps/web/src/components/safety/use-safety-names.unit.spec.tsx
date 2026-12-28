import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { renderHook } from '@testing-library/react';
import {
    ACTION_CATEGORIES,
    LADDERED_CATEGORIES,
    SAFETY_RAIL_ORDER,
    SAFETY_REASON_CODES,
    TRUST_RUNG_ORDER,
} from '@ever-works/contracts';
import en from '../../../messages/en.json';
import { useSafetyNames } from './use-safety-names';

function English({ children }: { children: ReactNode }) {
    return (
        <NextIntlClientProvider
            locale="en"
            messages={en}
            timeZone="UTC"
            onError={(error) => {
                throw error;
            }}
        >
            {children}
        </NextIntlClientProvider>
    );
}

describe('useSafetyNames', () => {
    it('has words for every kind of work, rung, rule and reason the API can answer with', () => {
        const { result } = renderHook(() => useSafetyNames(), { wrapper: English });
        const names = result.current;
        const words = [
            ...ACTION_CATEGORIES.map(names.category),
            ...LADDERED_CATEGORIES.map(names.categoryHelp),
            ...TRUST_RUNG_ORDER.map(names.rung),
            ...TRUST_RUNG_ORDER.map(names.rungHelp),
            ...SAFETY_RAIL_ORDER.map(names.rail),
            names.rail('taxonomy'),
            ...SAFETY_REASON_CODES.map(names.reason),
        ];

        expect(words.filter((text) => text.trim() === '')).toEqual([]);
    });
});
