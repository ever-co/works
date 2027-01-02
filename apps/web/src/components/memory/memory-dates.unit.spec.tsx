import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';
import type { MemoryFactDto } from '@/lib/api/memory-facts-types';
import type { MemoryFileRow, MemoryFolderNode } from '@/lib/api/memory-files-types';
import type { MemoryResponse } from '@/lib/api/memory-types';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { AgentMemoryPanel } from './AgentMemoryPanel';
import { FactRow } from './FactRow';
import { MemoryConsolidationSettings } from './MemoryConsolidationSettings';
import { MemoryFilesPanel } from './MemoryFilesPanel';
import { MemoryShell } from './MemoryShell';

vi.mock('./company-documents/NewCompanyDocumentButton', () => ({
    NewCompanyDocumentButton: () => <button type="button">new company document</button>,
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('next/navigation', () => ({
    usePathname: () => window.location.pathname,
}));

const NOON = '2026-08-01T12:00:00.000Z';
const GERMAN_DATE = '1. Aug. 2026';
const GERMAN_DATE_AND_TIME = /\d{2}\.0[78]\.2026, \d{2}:\d{2}/;
const TWO_HOURS = 2 * 60 * 60 * 1000;

const FOLDER: MemoryFolderNode = {
    id: 'folder-1',
    name: 'Invoices',
    parentId: null,
    path: '/Invoices',
    ownerAgentId: null,
    syncRepo: null,
    fileCount: 1,
    createdAt: NOON,
    updatedAt: NOON,
};

const FILE: MemoryFileRow = {
    id: 'file-1',
    source: 'upload',
    filename: 'receipt.pdf',
    mime: 'application/pdf',
    size: 2048,
    folderId: null,
    ownerAgentId: null,
    provenance: { chat: true },
    updatedAt: NOON,
};

const MEMORY: MemoryResponse = {
    documents: [
        {
            id: 'document-1',
            title: 'Tone of voice',
            description: null,
            path: 'brand/tone.md',
            workId: null,
            workName: null,
            class: 'brand',
            status: 'active',
            source: 'user',
            updatedAt: NOON,
            lastIndexedAt: null,
        },
    ],
    counts: { documents: 1, indexed: 1 },
    facets: { types: [], works: [], sources: [], statuses: [] },
} as unknown as MemoryResponse;

function fact(overrides: Partial<MemoryFactDto>): MemoryFactDto {
    return {
        id: 'fact-1',
        body: 'Invoices go out on the first of the month.',
        status: 'active',
        origin: 'user',
        scope: 'workspace',
        agentId: null,
        pinned: false,
        sourceRunId: null,
        sourceConversationId: null,
        sourceAgentId: null,
        recallCount: 0,
        lastRecalledAt: null,
        forgottenAt: null,
        restorableUntil: null,
        embedded: false,
        score: null,
        literalMatch: false,
        createdAt: NOON,
        updatedAt: NOON,
        ...overrides,
    };
}

function factRow(overrides: Partial<MemoryFactDto>): ReactElement {
    return (
        <FactRow
            fact={fact(overrides)}
            onEdit={vi.fn()}
            onTogglePin={vi.fn()}
            onForget={vi.fn()}
            onRestore={vi.fn()}
            onAccept={vi.fn()}
            onDiscard={vi.fn()}
        />
    );
}

function answerWith(bodies: Record<string, unknown>): void {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        const path = Object.keys(bodies).find((start) => url.startsWith(start));
        const body = path ? bodies[path] : {};
        return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
}

function renderInGerman(node: ReactElement) {
    return render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            {node}
        </NextIntlClientProvider>,
    );
}

describe('the dates on the German Memory page', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('says how long ago a fact was saved', () => {
        const createdAt = new Date(Date.now() - TWO_HOURS).toISOString();
        const { container } = renderInGerman(factRow({ createdAt }));
        expect(container.querySelector('time')).toHaveTextContent('vor 2 Stunden');
    });

    it('says until when a forgotten fact can be restored', () => {
        const { container } = renderInGerman(
            factRow({ status: 'forgotten', forgottenAt: NOON, restorableUntil: NOON }),
        );
        expect(container).toHaveTextContent(GERMAN_DATE);
    });

    it('shows when the last tidy-up ran', async () => {
        answerWith({
            '/api/memory/consolidation/settings': {
                enabled: true,
                cadence: 'weekly',
                mode: 'dry-run',
                notify: true,
                lastRunAt: NOON,
            },
        });
        renderInGerman(<MemoryConsolidationSettings />);
        expect(await screen.findByText(GERMAN_DATE_AND_TIME)).toBeInTheDocument();
    });

    it('shows when an agent session started', async () => {
        answerWith({
            '/api/agent-memory/check-availability': { available: true },
            '/api/agent-memory/sessions': { sessions: [{ id: 'session-1', startedAt: NOON }] },
        });
        renderInGerman(<AgentMemoryPanel />);
        const session = await screen.findByTestId('agent-memory-session');
        expect(session.textContent).toMatch(GERMAN_DATE_AND_TIME);
    });

    it('shows when a document was changed', () => {
        answerWith({});
        renderInGerman(<MemoryShell initial={MEMORY} />);
        const row = screen.getByTestId('memory-doc-document-1');
        expect(row).toHaveTextContent('Tone of voice');
        expect(row).toHaveTextContent(GERMAN_DATE);
    });

    it('shows when a folder and a file were changed', async () => {
        answerWith({
            '/api/memory/files/tree': { folders: [FOLDER] },
            '/api/memory/files': { files: [FILE] },
        });
        renderInGerman(<MemoryFilesPanel />);
        await screen.findByTestId('memory-files-folder-folder-1');
        expect(screen.getAllByText(GERMAN_DATE)).toHaveLength(2);
    });
});
