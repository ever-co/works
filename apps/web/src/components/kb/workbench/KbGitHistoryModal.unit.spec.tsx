import React from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KbDocumentDto } from '@ever-works/contracts';
import { localeMessages, rawText } from '@/lib/__tests__/locale-messages';

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ Link: 'a', useRouter: () => ({ refresh }) }));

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

function openHistory(backendAvailable = true) {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            <KbGitHistoryModal
                workId="w-1"
                document={{ id: 'd-1' } as KbDocumentDto}
                open
                backendAvailable={backendAvailable}
                onOpenChange={vi.fn()}
            />
        </NextIntlClientProvider>,
    );
}

/** Opens the history of a document with one version and asks to restore it. */
async function askToRestore() {
    const request = vi.spyOn(global, 'fetch');
    request.mockResolvedValueOnce(answer({ items: [COMMIT] }, 200));
    openHistory();
    fireEvent.click(await screen.findByTestId('kb-workbench-history-modal-restore'));
    return request;
}

function confirmRestore() {
    fireEvent.click(screen.getByTestId('kb-workbench-history-modal-confirm'));
}

afterEach(() => {
    vi.restoreAllMocks();
    refresh.mockClear();
});

describe('KbGitHistoryModal: restoring a version', () => {
    it('asks first and sends nothing when the person cancels', async () => {
        const request = await askToRestore();
        expect(screen.getByRole('alert')).toHaveTextContent(text(`${HISTORY}.restoreQuestion`));

        fireEvent.click(
            screen.getByRole('button', { name: text('dashboard.workDetail.kb.history.cancel') }),
        );

        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(request).toHaveBeenCalledTimes(1);
    });

    it('restores the chosen version, says so and reads the page again', async () => {
        const request = await askToRestore();
        request.mockResolvedValueOnce(answer({ id: 'd-1', body: 'The old text' }, 200));
        confirmRestore();

        const note = await screen.findByTestId('kb-workbench-history-modal-restored-note');
        expect(note).toHaveTextContent(text(`${HISTORY}.restoredNote`));
        expect(request).toHaveBeenLastCalledWith(
            '/api/works/w-1/kb/documents/d-1/restore',
            expect.objectContaining({
                method: 'POST',
                body: JSON.stringify({ commitSha: COMMIT.sha }),
            }),
        );
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('shows the reason of the API and leaves the page as it is', async () => {
        const request = await askToRestore();
        request.mockResolvedValueOnce(answer({ message: 'This document is locked.' }, 403));
        confirmRestore();

        const shown = await screen.findByTestId('kb-workbench-history-modal-row-error');
        expect(shown).toHaveTextContent('This document is locked.');
        expect(
            screen.queryByTestId('kb-workbench-history-modal-restored-note'),
        ).not.toBeInTheDocument();
        expect(refresh).not.toHaveBeenCalled();
    });

    it('shows the date of a version in the language of the page', async () => {
        await askToRestore();
        const row = screen.getByTestId('kb-workbench-history-modal-row');
        expect(row).toHaveTextContent(/0?1\.12\.2026/);
        expect(row).not.toHaveTextContent(COMMIT.authoredAt);
    });

    it('keeps the name apart from the date, so a page in Arabic does not mix them', async () => {
        await askToRestore();
        const row = screen.getByTestId('kb-workbench-history-modal-row');
        const apart = [...row.querySelectorAll('bdi')].map((part) => part.textContent);
        expect(apart).toEqual([COMMIT.authorName, expect.stringMatching(/2026/)]);
    });
});

describe('KbGitHistoryModal: without a history to ask for', () => {
    it('says that there are no commits yet and sends no request', () => {
        const request = vi.spyOn(global, 'fetch');
        openHistory(false);
        expect(screen.getByText(text(`${HISTORY}.placeholder`))).toBeInTheDocument();
        expect(request).not.toHaveBeenCalled();
    });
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
        const request = await askToRestore();
        request.mockResolvedValueOnce(new Response('<html></html>', { status: 404 }));
        confirmRestore();

        const shown = await screen.findByTestId('kb-workbench-history-modal-row-error');
        expect(shown).toHaveTextContent(text(`${HISTORY}.failed`));
        expect(shown).not.toHaveTextContent('HTTP');
    });
});
