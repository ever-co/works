import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { SharedViewNotActive } from './SharedViewNotActive';

function stubDevice(isDark: boolean) {
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: isDark })),
    );
}

describe('the page of a share link that is no longer active', () => {
    beforeEach(() => {
        document.documentElement.classList.remove('dark');
    });

    afterEach(() => {
        cleanup();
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
                <SharedViewNotActive />
            </NextIntlClientProvider>,
        );

        expect(
            screen.getByRole('heading', { name: 'This link is no longer active' }),
        ).toBeInTheDocument();
        expect(document.documentElement.classList.contains('dark')).toBe(isDark);
    });
});
