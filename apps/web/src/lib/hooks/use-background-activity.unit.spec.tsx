import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackgroundActivityProvider, useBackgroundActivity } from './use-background-activity';

const nav = vi.hoisted(() => ({ pathname: '/' }));

vi.mock('@/i18n/navigation', () => ({ usePathname: () => nav.pathname }));

/** The sidebar says that a Work is being generated, except on the pages of the Works themselves. */
function showsIndicatorOn(pathname: string): boolean {
    nav.pathname = pathname;
    const { result } = renderHook(() => useBackgroundActivity(), {
        wrapper: BackgroundActivityProvider,
    });
    act(() => result.current.markGenerating());
    return result.current.showWorkIndicator;
}

describe('useBackgroundActivity', () => {
    afterEach(cleanup);

    it.each(['/works', '/works/w1', '/org/balcony-club/works', '/org/balcony-club/works/w1/items'])(
        'shows no indicator on %s',
        (pathname) => {
            expect(showsIndicatorOn(pathname)).toBe(false);
        },
    );

    it.each(['/tasks', '/org/balcony-club/tasks'])('shows the indicator on %s', (pathname) => {
        expect(showsIndicatorOn(pathname)).toBe(true);
    });
});
