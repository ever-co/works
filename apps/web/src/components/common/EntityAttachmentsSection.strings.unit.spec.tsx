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
    readonly agentHint?: 'mission';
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

    it('says which Agents can read the files, where the page asks for it', () => {
        const hint =
            'Agenten, die an Aufgaben dieser Mission arbeiten, können diese Dateien lesen.';

        renderPanel();
        expect(screen.queryByText(hint, { exact: false })).not.toBeInTheDocument();
        cleanup();

        renderPanel({ agentHint: 'mission' });
        expect(screen.getByText(hint, { exact: false })).toBeInTheDocument();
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
