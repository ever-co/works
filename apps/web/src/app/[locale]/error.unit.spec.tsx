import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import PageError from './error';

function stubDevice(isDark: boolean) {
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: isDark })),
    );
}

describe('the error page that stands in place of a whole page', () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        document.documentElement.classList.remove('dark');
    });

    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        window.localStorage.clear();
        document.documentElement.classList.remove('dark');
    });

    it.each([
        { name: 'the saved dark theme', saved: 'dark', isDeviceDark: false, isDark: true },
        { name: 'the saved light theme', saved: 'light', isDeviceDark: true, isDark: false },
        { name: 'a dark device', saved: null, isDeviceDark: true, isDark: true },
        { name: 'a light device', saved: null, isDeviceDark: false, isDark: false },
    ])('has the colours of $name', ({ saved, isDeviceDark, isDark }) => {
        stubDevice(isDeviceDark);
        if (saved) window.localStorage.setItem('theme', saved);

        render(
            <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
                <PageError error={new Error('hidden')} retry={vi.fn()} />
            </NextIntlClientProvider>,
        );

        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
        expect(document.documentElement.classList.contains('dark')).toBe(isDark);
    });
});
