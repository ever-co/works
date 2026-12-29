import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getWork, serverFetch } = vi.hoisted(() => ({ getWork: vi.fn(), serverFetch: vi.fn() }));

vi.mock('@/lib/api/server-api', () => ({
    serverFetch,
    serverMutation: vi.fn(),
    ApiResponseError: class ApiResponseError extends Error {
        constructor(readonly statusCode: number) {
            super(`HTTP ${statusCode}`);
        }
    },
}));
vi.mock('@/lib/api', () => ({ workAPI: { get: getWork } }));
vi.mock('next/navigation', () => ({
    notFound: () => {
        throw new Error('not found');
    },
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/components/kb/workbench/WorkbenchShell', () => ({
    WorkbenchShell: (props: { center: ReactNode; backToList?: { href: string } }) => (
        <>
            <a href={props.backToList?.href}>back</a>
            {props.center}
        </>
    ),
}));
vi.mock('@/components/kb/workbench/WorkbenchUploadCoordinator', () => ({
    WorkbenchUploadCoordinator: () => null,
}));
vi.mock('@/components/kb/workbench/KbDocumentHeader', () => ({ KbDocumentHeader: () => null }));
vi.mock('@/components/kb/workbench/TiptapEditor', () => ({ TiptapEditor: () => <p>editor</p> }));
vi.mock('@/components/kb/workbench/KbMetadataPanel', () => ({ KbMetadataPanel: () => null }));
vi.mock('@/components/kb/workbench/KbDocumentViewerSwitch', () => ({
    KbDocumentViewerSwitch: () => null,
}));
vi.mock('@/components/kb/workbench/KbSearchPalette', () => ({ KbSearchPalette: () => null }));
vi.mock('@/components/kb/workbench/KbReviewBanner', () => ({ KbReviewBanner: () => null }));
vi.mock('@/components/works/detail/kb/KbDocumentView', () => ({
    KbDocumentView: ({ doc, canOverride }: { doc: { title: string }; canOverride: boolean }) => (
        <p>{`${doc.title}, override: ${canOverride}`}</p>
    ),
}));

import { ApiResponseError } from '@/lib/api/server-api';
import DocumentPage from './[...path]/page';

const OWN = '/works/w1/kb/documents/legal%2Fterms.md';
const INHERITED = '/works/w1/kb/inheritable/legal/terms.md?orgId=o1';
const PARAMS = { params: Promise.resolve({ id: 'w1', locale: 'en', path: ['legal', 'terms.md'] }) };

/** Answers the addresses given, and 404 for any other. */
function answer(documents: Record<string, object>): void {
    serverFetch.mockImplementation(async (endpoint: string) => {
        const found = documents[endpoint];
        if (!found) throw new (ApiResponseError as unknown as new (s: number) => Error)(404);
        return found;
    });
}

describe('the document page at a path the Organization has a document at', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getWork.mockResolvedValue({ work: { id: 'w1', userRole: 'editor', organizationId: 'o1' } });
    });

    it('opens it read-only when the Work has none of its own, with the override for an editor', async () => {
        answer({ [INHERITED]: { id: 'd1', workId: null, title: 'Terms', path: 'legal/terms.md' } });
        render(await DocumentPage(PARAMS));
        expect(screen.getByText('Terms, override: true')).toBeTruthy();
        expect(screen.queryByText('editor')).toBeNull();
        expect(screen.getByText('back').getAttribute('href')).toBe('/works/w1/kb');
    });

    it('offers a viewer no override', async () => {
        getWork.mockResolvedValue({ work: { id: 'w1', userRole: 'viewer', organizationId: 'o1' } });
        answer({ [INHERITED]: { id: 'd1', workId: null, title: 'Terms', path: 'legal/terms.md' } });
        render(await DocumentPage(PARAMS));
        expect(screen.getByText('Terms, override: false')).toBeTruthy();
    });

    it("opens the Work's own document when there is one", async () => {
        answer({ [OWN]: { id: 'd2', workId: 'w1', title: 'Our terms', path: 'legal/terms.md' } });
        render(await DocumentPage(PARAMS));
        expect(screen.getByText('editor')).toBeTruthy();
        expect(screen.getByText('back').getAttribute('href')).toBe('/works/w1/kb');
        expect(serverFetch).toHaveBeenCalledTimes(1);
    });

    it('is not found when there is neither', async () => {
        answer({});
        await expect(DocumentPage(PARAMS)).rejects.toThrow('not found');
    });
});
