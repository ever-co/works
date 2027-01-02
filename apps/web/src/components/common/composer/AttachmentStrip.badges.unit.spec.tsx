// The tile badges sit on the tile's corners, mirror in right-to-left pages and leave the caption readable.
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { AttachmentStrip } from './AttachmentStrip';
import type { ComposerAttachment, ComposerFileAttachment } from './attachments';

afterEach(cleanup);

const UPLOAD_ERROR = 'This file type is not accepted';
const PHYSICAL_SIDE = /(?:^|\s)-?(?:left|right)-/;
const INLINE_SIDE = /(?:^|\s)-?(?:start|end)-/;

function fileAttachment(
    name: string,
    overrides: Partial<ComposerFileAttachment> = {},
): ComposerFileAttachment {
    return {
        kind: 'file',
        localId: name,
        file: new File(['x'], name, { type: 'text/plain' }),
        displayName: name,
        progress: 100,
        uploading: false,
        ...overrides,
    };
}

const ATTACHMENTS: readonly ComposerAttachment[] = [
    fileAttachment('trail-notes.txt', { error: UPLOAD_ERROR }),
    fileAttachment('route-map.pdf', {
        file: new File(['x'], 'route-map.pdf', { type: 'application/pdf' }),
        url: '/api/uploads/user-1/route-map.pdf',
    }),
    fileAttachment('docs/intro.md', { kind: 'folder-file' }),
    {
        kind: 'github-repo',
        localId: 'repo',
        url: 'https://github.com/example/app',
        displayName: 'example/app',
    },
];

type PageDirection = 'ltr' | 'rtl';

function renderStrip(direction: PageDirection) {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <div dir={direction}>
                <AttachmentStrip
                    attachments={ATTACHMENTS}
                    onRemove={vi.fn()}
                    onRetry={vi.fn()}
                    onPreview={vi.fn()}
                />
            </div>
        </NextIntlClientProvider>,
    );
}

function classOf(element: Element): string {
    return element.getAttribute('class') ?? '';
}

function cornerBadges(): HTMLElement[] {
    return [
        screen.getByRole('button', { name: 'Retry upload of trail-notes.txt' }),
        screen.getByRole('link', { name: 'Download route-map.pdf' }),
        screen.getByRole('button', { name: 'Remove trail-notes.txt' }),
        screen.getByRole('button', { name: 'Remove folder docs' }),
        screen.getByRole('button', { name: 'Remove example/app' }),
    ];
}

describe.each<PageDirection>(['ltr', 'rtl'])(
    'AttachmentStrip tile badges in a %s page',
    (direction) => {
        it('keeps the retry badge on the tile, off the reason under it', () => {
            renderStrip(direction);

            const retry = screen.getByRole('button', { name: 'Retry upload of trail-notes.txt' });
            const anchor = retry.parentElement;
            if (!anchor) {
                throw new Error('the retry badge has no parent');
            }

            expect(anchor).toHaveClass('relative');
            expect(
                within(anchor).getByRole('button', { name: 'Preview trail-notes.txt' }),
            ).toBeInTheDocument();
            expect(within(anchor).queryByText(UPLOAD_ERROR)).toBeNull();
            expect(screen.getByText(UPLOAD_ERROR)).toBeInTheDocument();
        });

        it('places every corner badge from the inline start or end', () => {
            renderStrip(direction);

            for (const badge of cornerBadges()) {
                expect(classOf(badge)).not.toMatch(PHYSICAL_SIDE);
                expect(classOf(badge)).toMatch(INLINE_SIDE);
            }
            const folderTile = screen.getByRole('button', { name: 'Expand folder docs' });
            const folderCount = within(folderTile).getByText('1');
            expect(classOf(folderCount)).not.toMatch(PHYSICAL_SIDE);
        });

        it('lets a file name run in its own direction, cut with an ellipsis', () => {
            renderStrip(direction);

            const name = screen.getByText('trail-notes.txt');
            expect(name).toHaveAttribute('dir', 'auto');
            expect(name).toHaveClass('truncate');
        });
    },
);
