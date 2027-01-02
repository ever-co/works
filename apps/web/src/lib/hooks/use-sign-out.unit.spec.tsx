import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readKeptText, writeKeptText } from '@/lib/kb/use-kept-text';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/app/actions/auth', () => ({ logout: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

import { useSignOut } from './use-sign-out';

const KEPT = { fields: { body: 'Half a sentence' } };

/** What Next throws in the browser when an action redirects. */
function redirectError(): Error {
    return Object.assign(new Error('NEXT_REDIRECT'), {
        digest: 'NEXT_REDIRECT;push;/login;307;',
    });
}

describe('useSignOut and the texts kept in the tab', () => {
    beforeEach(() => {
        window.sessionStorage.clear();
        writeKeptText('work-document:doc-1', KEPT);
        window.sessionStorage.setItem('other', '1');
    });

    it('removes them, and nothing else, once the person is signed out', async () => {
        const { result } = renderHook(() => useSignOut());
        await act(async () => {
            await result.current(() => Promise.reject(redirectError())).catch(() => undefined);
        });
        expect(readKeptText('work-document:doc-1')).toBeNull();
        expect(window.sessionStorage.getItem('other')).toBe('1');
    });

    it('keeps them when the sign-out got no answer', async () => {
        const { result } = renderHook(() => useSignOut());
        await act(async () => {
            await result.current(() => Promise.reject(new TypeError('Failed to fetch')));
        });
        expect(readKeptText('work-document:doc-1')).toEqual(KEPT);
    });
});
