import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getWork, listDocuments, getInheritance } = vi.hoisted(() => ({
    getWork: vi.fn(),
    listDocuments: vi.fn(),
    getInheritance: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ workAPI: { get: getWork } }));
vi.mock('@/lib/api/kb', () => ({ kbAPI: { listDocuments, getInheritance } }));
vi.mock('next/navigation', () => ({
    notFound: () => {
        throw new Error('not found');
    },
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/components/help/HelpLink', () => ({ HelpLink: () => null }));
vi.mock('@/components/kb/workbench/KbSearchPalette', () => ({ KbSearchPalette: () => null }));
vi.mock('@/components/kb/workbench/KbStarterCards', () => ({
    KbStarterCards: () => <p>starter cards</p>,
}));
vi.mock('@/components/kb/workbench/KbCompanyDocumentsSettings', () => ({
    KbCompanyDocumentsSettings: ({ settings }: { settings: unknown }) => (
        <p>{settings ? 'company documents' : 'company documents failed'}</p>
    ),
}));
vi.mock('@/components/kb/workbench/WorkbenchShell', () => ({
    WorkbenchShell: ({ left, center }: { left: ReactNode; center: ReactNode }) => (
        <>
            {left}
            {center}
        </>
    ),
}));
vi.mock('@/components/kb/workbench/WorkbenchUploadCoordinator', () => ({
    WorkbenchUploadCoordinator: ({ canCreateDocument }: { canCreateDocument?: boolean }) =>
        canCreateDocument ? <button>new document</button> : null,
}));

import WorkKnowledgeBasePage from './page';

async function open(role: string, organizationId: string | null = null) {
    getWork.mockResolvedValue({ work: { id: 'w1', userRole: role, organizationId } });
    render(await WorkKnowledgeBasePage({ params: Promise.resolve({ id: 'w1', locale: 'en' }) }));
}

describe('the start page of a Knowledge Base', () => {
    beforeEach(() => {
        listDocuments.mockResolvedValue({ items: [], total: 0 });
    });

    it('offers an editor "New document" and the starter cards while it is empty', async () => {
        await open('editor');
        expect(screen.getByText('new document')).toBeTruthy();
        expect(screen.getByText('starter cards')).toBeTruthy();
    });

    it('offers a viewer neither', async () => {
        await open('viewer');
        expect(screen.queryByText('new document')).toBeNull();
        expect(screen.queryByText('starter cards')).toBeNull();
    });

    it('offers the choice about company documents in a Work of an organization only', async () => {
        await open('editor');
        expect(screen.queryByText(/company documents/)).toBeNull();
        expect(getInheritance).not.toHaveBeenCalled();

        getInheritance.mockResolvedValueOnce({ modes: { legal: 'override' } });
        await open('editor', 'o1');
        expect(screen.getByText('company documents')).toBeTruthy();

        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        getInheritance.mockRejectedValueOnce(new Error('down'));
        await open('editor', 'o1');
        expect(screen.getByText('company documents failed')).toBeTruthy();
    });

    it('asks for the documents and the choice at the same time', async () => {
        const list = { items: [], total: 0 };
        let sendList: (answer: typeof list) => void = () => undefined;
        const waiting = new Promise<typeof list>((resolve) => {
            sendList = resolve;
        });
        listDocuments.mockReturnValueOnce(waiting);
        getInheritance.mockImplementationOnce(async () => {
            sendList(list);
            return { modes: { legal: 'override' } };
        });

        await open('editor', 'o1');
        expect(screen.getByText('company documents')).toBeTruthy();
    });

    it('tells a viewer what they can do, never to drag a file', async () => {
        await open('viewer');
        expect(screen.getByText('workbench.forViewers.empty')).toBeTruthy();
        expect(screen.queryByText('workbench.empty')).toBeNull();
    });

    it('tells a viewer to select a document once there is one', async () => {
        listDocuments.mockResolvedValueOnce({ items: [{ id: 'd1' }], total: 1 });
        await open('viewer');
        expect(screen.getByText('workbench.forViewers.select')).toBeTruthy();
    });

    it('keeps telling an editor that a file can be dragged', async () => {
        await open('editor');
        expect(screen.getByText('workbench.empty')).toBeTruthy();
    });

    it('shows no starter cards once there is a document, or when the list failed', async () => {
        listDocuments.mockResolvedValueOnce({ items: [{ id: 'd1' }], total: 1 });
        await open('owner');
        expect(screen.queryByText('starter cards')).toBeNull();

        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        listDocuments.mockRejectedValueOnce(new Error('down'));
        await open('owner');
        expect(screen.queryByText('starter cards')).toBeNull();
    });
});
