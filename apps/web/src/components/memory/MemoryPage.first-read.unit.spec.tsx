import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { MemoryResponse } from '@/lib/api/memory-types';

const { browserApiFetch, readMemory } = vi.hoisted(() => ({
    browserApiFetch: vi.fn(),
    readMemory: vi.fn(),
}));

vi.mock('@/lib/api/browser-api', () => ({ browserApiFetch }));
vi.mock('@/lib/api/memory', async () => ({
    ...(await vi.importActual<object>('@/lib/api/memory-types')),
    memoryAPI: { get: readMemory },
}));
vi.mock('@/lib/api/memory-facts', () => ({
    memoryFactsAPI: { list: vi.fn(), get: vi.fn() },
    settleInitialMemoryFacts: async () => ({ facts: undefined, loadFailed: false }),
    withFactOnTop: (facts: unknown) => facts,
}));
vi.mock('@/lib/api/knowledge-library', () => ({ knowledgeLibraryAPI: {} }));
vi.mock('@/lib/api/meetings', () => ({ meetingsAPI: { list: async () => [] } }));
vi.mock('@/lib/api/work', () => ({ workAPI: { getAll: async () => ({ works: [] }) } }));
vi.mock('@/lib/api/load-error-text', () => ({ loadErrorText: async () => 'failed' }));
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children }: { children: ReactNode }) => <a href="#document">{children}</a>,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/components/meetings', () => ({ MeetingsList: () => <p>Meetings block</p> }));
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

import MemoryPage from '@/app/[locale]/(dashboard)/memory/page';

const FAILED = 'We could not load these documents.';
const EMPTY = 'Nothing in Memory yet.';

const NOTHING: MemoryResponse = {
    documents: [],
    counts: { documents: 0, indexed: 0 },
    facets: { types: [], works: [], sources: [], statuses: [] },
};

const ONE_PLAN: MemoryResponse = {
    ...NOTHING,
    documents: [
        {
            id: 'plan',
            title: 'Launch plan',
            description: null,
            path: 'plan.md',
            workId: null,
            workName: null,
            class: 'brand',
            status: 'active',
            source: 'user',
            updatedAt: '2026-12-01T12:00:00.000Z',
            lastIndexedAt: null,
        },
    ],
    counts: { documents: 200, indexed: 200 },
};

async function open() {
    const page = await MemoryPage({ searchParams: Promise.resolve({}) });
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
            {page}
        </NextIntlClientProvider>,
    );
}

/** Lena has 200 documents and opens Memory while the server restarts. */
describe('Memory when its first read failed', () => {
    beforeEach(() => {
        window.localStorage.clear();
        browserApiFetch.mockReset();
        readMemory.mockReset();
    });

    it('says that the documents could not be loaded, and Try again brings them', async () => {
        readMemory.mockRejectedValue(new TypeError('fetch failed'));
        browserApiFetch.mockResolvedValue(new Response(JSON.stringify(ONE_PLAN)));
        await open();

        expect(screen.getByText(FAILED)).toBeInTheDocument();
        expect(screen.queryByText(EMPTY)).toBeNull();
        expect(screen.queryByText(/documents indexed/)).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(await screen.findByText('Launch plan')).toBeInTheDocument();
        expect(screen.getByText('200 documents indexed')).toBeInTheDocument();
        expect(screen.queryByText(FAILED)).toBeNull();
    });

    it('keeps the empty state for a Memory that is really empty', async () => {
        readMemory.mockResolvedValue(NOTHING);
        await open();

        expect(screen.getByText(EMPTY)).toBeInTheDocument();
        expect(screen.queryByText(FAILED)).toBeNull();
        expect(browserApiFetch).not.toHaveBeenCalled();
    });
});
