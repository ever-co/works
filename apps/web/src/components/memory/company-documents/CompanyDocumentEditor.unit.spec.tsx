import type { ChangeEvent } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KbDocumentBodyDto } from '@ever-works/contracts';

const { save, remove, push, markRead } = vi.hoisted(() => ({
    markRead: vi.fn(async () => undefined),
    save: vi.fn(),
    remove: vi.fn(),
    push: vi.fn(),
}));

vi.mock('next-intl', () => ({
    useTranslations: () => Object.assign((key: string) => key, { has: () => true }),
}));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push }), Link: () => null }));
vi.mock('@/app/actions/company-documents', () => ({
    saveCompanyDocumentAction: save,
    deleteCompanyDocumentAction: remove,
}));
vi.mock('@/components/knowledge/library-client', () => ({ knowledgeLibraryClient: { markRead } }));
vi.mock('@/components/markdown/MarkdownField', () => ({
    MarkdownField: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
        <textarea
            data-testid="text"
            value={value}
            onChange={(event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value)}
        />
    ),
}));

import { CompanyDocumentEditor } from './CompanyDocumentEditor';

const DOCUMENT = {
    id: 'doc-1',
    title: 'Terms',
    class: 'legal',
    status: 'active',
    reviewState: null,
    description: null,
    body: 'Our old address.',
    contentHash: 'hash-1',
} as KbDocumentBodyDto;

function open(document: Partial<KbDocumentBodyDto> = {}) {
    return render(
        <CompanyDocumentEditor organizationId="org-1" document={{ ...DOCUMENT, ...document }} />,
    );
}

const type = (text: string) =>
    fireEvent.change(screen.getByTestId('text'), { target: { value: text } });
const click = (testId: string) => fireEvent.click(screen.getByTestId(testId));
const text = () => (screen.getByTestId('text') as HTMLTextAreaElement).value;
const title = () => (screen.getByTestId('company-document-title') as HTMLInputElement).value;

describe('CompanyDocumentEditor', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        window.sessionStorage.clear();
        save.mockImplementation(async ({ changes }) => ({
            ok: true,
            document: { ...DOCUMENT, ...changes, contentHash: 'hash-2' },
        }));
        remove.mockResolvedValue({ ok: true });
    });
    afterEach(cleanup);

    it('sends nothing while the person types, then only what changed', async () => {
        open();
        expect(screen.getByTestId('company-document-save')).toHaveProperty('disabled', true);
        type('Our new address.');
        expect(save).not.toHaveBeenCalled();

        click('company-document-save');
        await screen.findByTestId('company-document-saved');
        expect(save).toHaveBeenCalledWith({
            organizationId: 'org-1',
            docId: 'doc-1',
            changes: { body: 'Our new address.' },
            baseContentHash: 'hash-1',
        });
        expect(screen.getByTestId('company-document-save')).toHaveProperty('disabled', true);
    });

    it('publishes a draft together with its text', async () => {
        open({ status: 'draft', body: '' });
        expect(screen.getByTestId('company-document-state').textContent).toBe('stateDraft');
        type('We write short sentences.');
        click('company-document-publish');
        await waitFor(() => expect(save).toHaveBeenCalled());
        expect(save.mock.calls[0][0].changes).toEqual({
            body: 'We write short sentences.',
            status: 'active',
        });
        expect((await screen.findByTestId('company-document-state')).textContent).toBe(
            'stateActive',
        );
    });

    it('asks before it archives, and keeps a text that is not saved', async () => {
        open();
        type('Half a sentence');
        click('company-document-archive');
        expect(save).not.toHaveBeenCalled();
        fireEvent.click(await screen.findByTestId('company-document-confirm-archive-confirm'));
        await screen.findByTestId('company-document-restore');
        expect(save.mock.calls[0][0].changes).toEqual({ status: 'archived' });
        expect(text()).toBe('Half a sentence');
    });

    it('restores a draft as a draft, and says so', async () => {
        open({ status: 'archived', archivedFromStatus: 'draft' });
        click('company-document-restore');
        expect((await screen.findByTestId('company-document-saved')).textContent).toBe(
            'restoredAsDraft',
        );
        expect(save.mock.calls[0][0].changes).toEqual({ status: 'draft' });
    });

    it('restores a published document as published', async () => {
        open({ status: 'archived' });
        click('company-document-restore');
        expect((await screen.findByTestId('company-document-saved')).textContent).toBe(
            'restoredPublished',
        );
        expect(save.mock.calls[0][0].changes).toEqual({ status: 'active' });
    });

    it('never writes over the text of somebody else without asking', async () => {
        const current = { ...DOCUMENT, body: 'From Paul.', contentHash: 'hash-paul' };
        save.mockResolvedValueOnce({ ok: false, problem: 'conflict', current });
        open();
        type('From Marie.');
        click('company-document-save');
        await screen.findByTestId('company-document-conflict');
        expect(text()).toBe('From Marie.');

        fireEvent.click(screen.getByText('saveMine'));
        await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
        expect(save.mock.calls[1][0]).toMatchObject({
            changes: { body: 'From Marie.' },
            baseContentHash: 'hash-paul',
        });
    });

    it('shows the text of somebody else when the person asks for it', async () => {
        const current = {
            ...DOCUMENT,
            title: "Paul's title",
            body: 'From Paul.',
            contentHash: 'hash-paul',
        };
        save.mockResolvedValueOnce({ ok: false, problem: 'conflict', current });
        open();
        type('From Marie.');
        click('company-document-save');
        await screen.findByTestId('company-document-conflict');
        fireEvent.click(screen.getByText('useTheirs'));
        expect(text()).toBe('From Paul.');
        expect(title()).toBe("Paul's title");
        expect(screen.queryByTestId('company-document-conflict')).toBeNull();
        expect(screen.getByTestId('company-document-save')).toHaveProperty('disabled', true);
    });

    it('brings an unsaved text back after a visit to another page', async () => {
        const first = open();
        type('Not saved yet');
        first.unmount();

        open({ title: 'A newer title' });
        await screen.findByTestId('company-document-kept');
        expect(text()).toBe('Not saved yet');
        expect(title()).toBe('A newer title');
        fireEvent.click(screen.getByText('discardKept'));
        expect(text()).toBe('Our old address.');
    });

    it('counts the own save as read', async () => {
        save.mockResolvedValueOnce({
            ok: true,
            document: { ...DOCUMENT, body: 'Our new address.', revision: 5 },
        });
        render(
            <CompanyDocumentEditor
                organizationId="org-1"
                document={{ ...DOCUMENT, revision: 4 }}
                readRevision={4}
            />,
        );
        type('Our new address.');
        click('company-document-save');
        await waitFor(() => expect(markRead.mock.calls).toEqual([['doc-1', 5]]));
    });

    it('says what to do when the save is refused', async () => {
        save.mockResolvedValueOnce({ ok: false, problem: 'errorForbidden' });
        open();
        type('Our new address.');
        click('company-document-save');
        const problem = await screen.findByTestId('company-document-problem');
        expect(problem.textContent).toBe('errorForbidden');
        expect(text()).toBe('Our new address.');
    });

    it('asks before it deletes, then goes back to Memory', async () => {
        open();
        click('company-document-delete');
        expect(remove).not.toHaveBeenCalled();
        fireEvent.click(await screen.findByTestId('company-document-confirm-delete-confirm'));
        await waitFor(() => expect(push).toHaveBeenCalledWith('/memory'));
        expect(remove).toHaveBeenCalledWith({ organizationId: 'org-1', docId: 'doc-1' });
    });
});
