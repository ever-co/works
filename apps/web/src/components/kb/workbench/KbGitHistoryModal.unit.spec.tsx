import React from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KbDocumentDto } from '@ever-works/contracts';
import { localeMessages, rawText } from '@/lib/__tests__/locale-messages';
vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));

import { KbGitHistoryModal } from './KbGitHistoryModal';

const HISTORY = 'dashboard.workDetail.kb.workbench.history';
const text = (key: string) => rawText('de', key);

const COMMIT = {
    sha: 'a1b2c3d4',
    message: 'Update the opening hours',
    authorName: 'Marie Example',
    authoredAt: '2026-12-01T09:00:00.000Z',
};

function answer(body: unknown, status: number): Response {
    return new Response(JSON.stringify(body), { status });
}

function openHistory() {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            <KbGitHistoryModal
                workId="w-1"
                document={{ id: 'd-1' } as KbDocumentDto}
                open
                onOpenChange={vi.fn()}
            />
        </NextIntlClientProvider>,
    );
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('KbGitHistoryModal: a request that failed', () => {
    it('says that the history was not loaded, and nothing about restoring', async () => {
        vi.spyOn(global, 'fetch').mockResolvedValue(answer(null, 404));
        openHistory();
        const shown = await screen.findByTestId('kb-workbench-history-modal-error');
        expect(shown).toHaveTextContent(text(`${HISTORY}.loadFailed`));
        expect(shown).not.toHaveTextContent(text(`${HISTORY}.failed`));
    });

    it('says in the page language that the server did not answer', async () => {
        vi.spyOn(global, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
        openHistory();
        const shown = await screen.findByTestId('kb-workbench-history-modal-error');
        expect(shown).toHaveTextContent(text('api.errors.noAnswer'));
    });

    it('says next to the version that restoring it failed', async () => {
        const request = vi.spyOn(global, 'fetch');
        request.mockResolvedValueOnce(answer({ items: [COMMIT] }, 200));
        openHistory();
        const restore = await screen.findByTestId('kb-workbench-history-modal-restore');

        request.mockResolvedValueOnce(new Response('<html></html>', { status: 404 }));
        fireEvent.click(restore);

        const shown = await screen.findByTestId('kb-workbench-history-modal-row-error');
        expect(shown).toHaveTextContent(text(`${HISTORY}.failed`));
        expect(shown).not.toHaveTextContent('HTTP');
    });
});
