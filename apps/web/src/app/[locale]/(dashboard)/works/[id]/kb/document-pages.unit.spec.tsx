import { beforeEach, describe, expect, it, vi } from 'vitest';

const { serverFetch } = vi.hoisted(() => ({ serverFetch: vi.fn() }));

vi.mock('@/lib/api/server-api', () => ({
    serverFetch,
    serverMutation: vi.fn(),
    ApiResponseError: class ApiResponseError extends Error {},
}));
vi.mock('@/lib/api', () => ({ workAPI: { get: async () => ({ work: { id: 'w1' } }) } }));
vi.mock('next/navigation', () => ({
    notFound: () => {
        throw new Error('not found');
    },
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/components/kb/EmbeddedKbViewer', () => ({ EmbeddedKbViewer: () => null }));
vi.mock('@/components/kb/workbench/WorkbenchShell', () => ({ WorkbenchShell: () => null }));
vi.mock('@/components/kb/workbench/WorkbenchUploadCoordinator', () => ({
    WorkbenchUploadCoordinator: () => null,
}));
vi.mock('@/components/kb/workbench/KbDocumentHeader', () => ({ KbDocumentHeader: () => null }));
vi.mock('@/components/kb/workbench/TiptapEditor', () => ({ TiptapEditor: () => null }));
vi.mock('@/components/kb/workbench/KbMetadataPanel', () => ({ KbMetadataPanel: () => null }));
vi.mock('@/components/kb/workbench/KbDocumentViewerSwitch', () => ({
    KbDocumentViewerSwitch: () => null,
}));
vi.mock('@/components/kb/workbench/KbSearchPalette', () => ({ KbSearchPalette: () => null }));
vi.mock('@/components/kb/workbench/KbReviewBanner', () => ({ KbReviewBanner: () => null }));
vi.mock('@/components/works/detail/kb/KbDocumentView', () => ({ KbDocumentView: () => null }));

import DocumentPage, { generateMetadata as documentMetadata } from './[...path]/page';
import EmbeddedPage, { generateMetadata as embeddedMetadata } from './embed/[...path]/page';

/** A page gets the parts of its address as the browser sent them, still encoded. */
function paramsOf(path: string[]) {
    return { params: Promise.resolve({ id: 'w1', locale: 'en', path }) };
}

function askedPaths(): string[] {
    return serverFetch.mock.calls.map(([endpoint]) => endpoint as string);
}

function documentAddress(path: string): string {
    return `/works/w1/kb/documents/${encodeURIComponent(path)}`;
}

const PAGES = [
    ['the document page', DocumentPage, documentMetadata],
    ['the embedded page', EmbeddedPage, embeddedMetadata],
] as const;

describe.each(PAGES)('%s of the Knowledge Base', (_name, Page, generateMetadata) => {
    beforeEach(() => {
        vi.clearAllMocks();
        serverFetch.mockResolvedValue({ id: 'd1', title: 'About us', path: 'brand/about.md' });
    });

    it.each([
        [['brand', 'voice.md'], 'brand/voice.md'],
        [['brand', '%C3%9Cber%20uns.md'], 'brand/Über uns.md'],
        [['brand', '100%25.md'], 'brand/100%.md'],
        [['brand', '100%.md'], 'brand/100%.md'],
    ])('asks for the document that %j names', async (parts, path) => {
        await Page(paramsOf(parts));
        expect(askedPaths()).toContain(documentAddress(path));

        serverFetch.mockClear();
        await generateMetadata(paramsOf(parts));
        expect(askedPaths()).toEqual([documentAddress(path)]);
    });

    it.each([[['%2e%2e']], [['..']], [['brand', '%2e%2e%2fvoice.md']]])(
        'asks the API nothing for %j',
        async (parts) => {
            await expect(Page(paramsOf(parts))).rejects.toThrow('not found');
            await generateMetadata(paramsOf(parts));

            expect(serverFetch).not.toHaveBeenCalled();
        },
    );
});
