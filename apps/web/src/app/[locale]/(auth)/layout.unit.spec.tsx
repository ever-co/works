import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh }) }));

import { readBrowserTimezoneCookie } from '@/lib/browser-timezone';
import OnboardingLayout from '../onboarding/layout';
import SignInLayout from './layout';

describe.each([
    ['the sign-in pages', SignInLayout],
    ['the start without an account', OnboardingLayout],
])("the browser's time zone on %s", (_name, Layout) => {
    beforeEach(() => {
        document.cookie = 'ew-browser-tz=; path=/; max-age=0';
        vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
            timeZone: 'Europe/Berlin',
        } as Intl.ResolvedDateTimeFormatOptions);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        refresh.mockReset();
    });

    it('is known before Home is shown for the first time', () => {
        render(<Layout>the form</Layout>);

        expect(screen.getByText('the form')).toBeInTheDocument();
        expect(readBrowserTimezoneCookie(document.cookie)).toBe('Europe/Berlin');
        expect(refresh).not.toHaveBeenCalled();
    });
});
