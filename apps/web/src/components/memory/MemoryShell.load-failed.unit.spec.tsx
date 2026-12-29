import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { MemoryDocument, MemoryResponse } from '@/lib/api/memory-types';

const { browserApiFetch } = vi.hoisted(() => ({ browserApiFetch: vi.fn() }));

vi.mock('@/lib/api/browser-api', () => ({ browserApiFetch }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children: ReactNode }) => <a href="#document">{children}</a>,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('./company-documents/NewCompanyDocumentButton', () => ({
    NewCompanyDocumentButton: () => null,
}));
vi.mock('@/components/help/HelpLink', () => ({ HelpLink: () => null }));
vi.mock('./MemoryReviewPanel', () => ({ MemoryReviewPanel: () => null }));
vi.mock('./MemoryFilesPanel', () => ({ MemoryFilesPanel: () => null }));
vi.mock('./MemoryUploadsPanel', () => ({ MemoryUploadsPanel: () => null }));
vi.mock('./AgentMemoryPanel', () => ({ AgentMemoryPanel: () => null }));
vi.mock('./MemoryConsolidationSettings', () => ({ MemoryConsolidationSettings: () => null }));
vi.mock('@/components/knowledge/LibraryPanel', () => ({ LibraryPanel: () => null }));

import { MemoryShell } from './MemoryShell';

const FAILED = 'We could not load these documents.';
const LAUNCH = 'memory-filter-chip-mission:m1';

function memoryWith(title: string): MemoryResponse {
    const document: MemoryDocument = {
        id: title,
        title,
        description: null,
        path: 'notes.md',
        workId: null,
        workName: null,
        class: 'brand',
        status: 'active',
        source: 'user',
        updatedAt: '2026-12-01T12:00:00.000Z',
        lastIndexedAt: null,
    };
    const missions = [{ value: 'm1', label: 'Launch', count: 7 }];
    return {
        documents: [document],
        counts: { documents: 1, indexed: 42 },
        facets: { types: [], works: [], sources: [], statuses: [], missions },
    };
}

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function open() {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
            <MemoryShell initial={memoryWith('Summer party')} />
        </NextIntlClientProvider>,
    );
}

/** Lena filters her Memory by the Mission "Launch". */
describe('Memory when a filter could not be loaded', () => {
    beforeEach(() => {
        window.localStorage.clear();
        browserApiFetch.mockReset();
    });

    it.each([
        ['was refused', () => Promise.resolve(answer({ message: 'down' }, 503))],
        ['got lost', () => Promise.reject(new TypeError('Failed to fetch'))],
    ])('says so after an answer that %s, without the earlier list', async (_how, fetched) => {
        browserApiFetch.mockImplementation(fetched);
        open();
        fireEvent.click(screen.getByTestId(LAUNCH));

        expect(await screen.findByText(FAILED)).toBeInTheDocument();
        expect(screen.queryByText('Summer party')).toBeNull();
        expect(screen.queryByText('42 documents indexed')).toBeNull();
        expect(screen.getByTestId(LAUNCH)).toHaveTextContent(/^Launch$/);
        expect(screen.getByTestId(LAUNCH)).toHaveAttribute('aria-pressed', 'true');
    });

    it('asks again for the same filter, and the line goes once there is a list', async () => {
        browserApiFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        browserApiFetch.mockResolvedValueOnce(answer(memoryWith('Launch plan')));
        open();
        fireEvent.click(screen.getByTestId(LAUNCH));
        await screen.findByText(FAILED);
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

        expect(await screen.findByText('Launch plan')).toBeInTheDocument();
        expect(screen.queryByText(FAILED)).toBeNull();
        const [first, second] = browserApiFetch.mock.calls.map(([address]) => address);
        expect(first).toContain('mission=m1');
        expect(second).toBe(first);
    });

    it('says nothing about a request that a newer one overtook', async () => {
        browserApiFetch.mockImplementationOnce(
            (_address: string, { signal }: RequestInit) =>
                new Promise((_resolve, reject) => {
                    signal?.addEventListener('abort', () => reject(new Error('aborted')));
                }),
        );
        browserApiFetch.mockResolvedValueOnce(answer(memoryWith('Launch plan')));
        open();
        fireEvent.click(screen.getByTestId(LAUNCH));
        await waitFor(() => expect(browserApiFetch).toHaveBeenCalledTimes(1));
        fireEvent.change(screen.getByTestId('memory-search'), { target: { value: 'plan' } });

        expect(await screen.findByText('Launch plan')).toBeInTheDocument();
        expect(screen.queryByText(FAILED)).toBeNull();
    });
});
