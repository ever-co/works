import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
    useTranslations: (namespace: string) => (key: string, values?: Record<string, unknown>) => {
        const name = `${namespace}.${key}`;
        if (!values) return name;
        return `${name} ${Object.values(values).join(' ')}`;
    },
}));

vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));

import { KbAddDocModal } from './KbAddDocModal';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('KbAddDocModal', () => {
    it('says that the existing tags cannot load, without the technical cause', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 502 })));

        render(<KbAddDocModal workId="work-1" onConfirm={vi.fn()} onCancel={vi.fn()} />);

        const hint = await screen.findByText(/tagsFetchFailed/);
        expect(hint.textContent).toBe('dashboard.workDetail.kb.classify.tagsFetchFailed');
    });
});
