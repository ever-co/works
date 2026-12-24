// A file attached to a Mission, Idea or Agent keeps the name it was picked with after a reload.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

const UPLOAD_ID = 'a'.repeat(64);
const ROW: EntityAttachmentRow = {
    id: 'att-1',
    uploadId: UPLOAD_ID,
    createdAt: '2026-12-24T09:00:00.000Z',
};

function renderSection(
    initial: EntityAttachmentRow[],
    onAttach: (uploadId: string, filename: string) => Promise<EntityAttachmentRow> = vi.fn(),
) {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <EntityAttachmentsSection
                initial={initial}
                onAttach={onAttach}
                onDetach={vi.fn()}
                uploader={() => Promise.resolve({ id: UPLOAD_ID })}
                testId="attachments"
            />
        </NextIntlClientProvider>,
    );
}

describe('EntityAttachmentsSection file names', () => {
    it('sends the name of the picked file with its upload', async () => {
        const onAttach = vi.fn(async () => ROW);
        renderSection([], onAttach);

        fireEvent.change(screen.getByTestId('attachments-input'), {
            target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] },
        });

        await waitFor(() => expect(onAttach).toHaveBeenCalledWith(UPLOAD_ID, 'notes.txt'));
    });

    it('shows the name a loaded row carries, not the id of its upload', () => {
        renderSection([{ ...ROW, filename: 'notes.txt' }]);

        expect(screen.getAllByText('notes.txt').length).toBeGreaterThan(0);
        expect(screen.queryByText(UPLOAD_ID)).toBeNull();
    });
});
