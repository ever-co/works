// The attachment panel of a Mission, Idea, Agent or Task reads in the page language.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { EntityAttachmentsSection, type EntityAttachmentRow } from './EntityAttachmentsSection';

// The section's button can render as a link; routing is not under test here.
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

afterEach(cleanup);

const TEST_ID = 'attachments';
const OWN_COMPUTER = 'Ein Lauf auf einem Ihrer eigenen Computer erhält nur ihre Namen.';

const BRIEF: EntityAttachmentRow = {
    id: 'att-1',
    uploadId: 'upload-1',
    createdAt: '2026-12-01T10:00:00.000Z',
    filename: 'brief.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 2048,
    url: '/api/uploads/upload-1/file',
};

interface PanelOptions {
    readonly onDetach?: (attachmentId: string) => Promise<{ deleted: true }>;
    readonly uploader?: (file: File) => Promise<{ id: string; url?: string }>;
    readonly title?: string;
    readonly agentHint?: 'task' | 'mission' | 'idea' | 'agent';
}

function renderPanel(options: PanelOptions = {}) {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            <EntityAttachmentsSection
                initial={[BRIEF]}
                onAttach={vi.fn()}
                onDetach={options.onDetach ?? vi.fn()}
                uploader={options.uploader}
                title={options.title}
                agentHint={options.agentHint}
                testId={TEST_ID}
            />
        </NextIntlClientProvider>,
    );
}

describe('EntityAttachmentsSection labels', () => {
    it('labels the panel and its file in German', () => {
        renderPanel();

        expect(screen.getByRole('heading', { name: 'Anhänge' })).toBeInTheDocument();
        expect(screen.getByText('1 Datei')).toBeInTheDocument();
        expect(screen.getByText('Datei hierher ziehen und ablegen oder')).toBeInTheDocument();
        expect(screen.getByTestId(`${TEST_ID}-browse`)).toHaveTextContent('Durchsuchen');
        expect(screen.getByTitle('brief.pdf öffnen')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'brief.pdf trennen' })).toHaveAttribute(
            'title',
            'Trennen',
        );
    });

    it('keeps the heading a page passes', () => {
        renderPanel({ title: 'Unterlagen' });

        expect(screen.getByRole('heading', { name: 'Unterlagen' })).toBeInTheDocument();
    });

    it.each([
        ['task', 'Agenten, die an dieser Aufgabe arbeiten, können die Eingabedateien lesen.'],
        [
            'mission',
            'Agenten, die an Aufgaben dieser Mission arbeiten, können diese Dateien lesen.',
        ],
        ['idea', 'Agenten, die an Aufgaben dieser Idee arbeiten, können diese Dateien lesen.'],
        ['agent', 'Dieser Agent kann diese Dateien bei seiner Arbeit lesen.'],
    ] as const)('says which Agents can read the files on the page of a %s', (agentHint, hint) => {
        renderPanel({ agentHint });

        expect(screen.getByText(hint, { exact: false })).toHaveTextContent(OWN_COMPUTER);
    });

    it('says nothing about Agents where the page does not ask for it', () => {
        renderPanel();

        expect(screen.queryByText(OWN_COMPUTER, { exact: false })).not.toBeInTheDocument();
    });

    it('shows the upload in progress in German', async () => {
        renderPanel({ uploader: () => new Promise(() => {}) });
        fireEvent.change(screen.getByTestId(`${TEST_ID}-input`), {
            target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] },
        });

        expect(await screen.findByText('Hochladen…')).toBeInTheDocument();
    });

    it('says the detach failed in German when the failure has no message', async () => {
        renderPanel({ onDetach: () => Promise.reject('offline') });
        fireEvent.click(screen.getByTestId(`${TEST_ID}-detach-${BRIEF.id}`));

        expect(await screen.findByRole('alert')).toHaveTextContent('Trennen fehlgeschlagen');
    });

    it('shows the message a failed detach comes with as it was written', async () => {
        renderPanel({
            onDetach: () => Promise.reject(new Error('This file is still used by a Task.')),
        });
        fireEvent.click(screen.getByTestId(`${TEST_ID}-detach-${BRIEF.id}`));

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'This file is still used by a Task.',
        );
    });

    it('says the detach failed when the error message is empty', async () => {
        renderPanel({ onDetach: () => Promise.reject(new Error('')) });
        fireEvent.click(screen.getByTestId(`${TEST_ID}-detach-${BRIEF.id}`));

        expect(await screen.findByRole('alert')).toHaveTextContent('Trennen fehlgeschlagen');
    });
});
