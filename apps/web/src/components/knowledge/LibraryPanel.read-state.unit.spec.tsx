import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { KbLibraryListDto, KbLibraryTreeDto } from '@ever-works/contracts';
import { libraryDoc, libraryTree } from './__tests__/library-fixtures';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, vars?: Record<string, unknown>) =>
        vars ? `${key}:${JSON.stringify(vars)}` : key,
    useLocale: () => 'en-US',
}));
vi.mock('@/components/kb/use-kb-value-label', () => ({
    useKbValueLabel: () => (_kind: string, value: string) => value,
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) =>
        React.createElement('a', { href, ...rest }, children),
}));

const { toastMock, client } = vi.hoisted(() => ({
    toastMock: { success: vi.fn(), error: vi.fn() },
    client: {
        list: vi.fn(),
        tree: vi.fn(),
        markRead: vi.fn(),
        markUnread: vi.fn(),
        pin: vi.fn(),
        unpin: vi.fn(),
        markFolderRead: vi.fn(),
        undoFolderRead: vi.fn(),
    },
}));

vi.mock('@/lib/hooks/use-workspace-scope', () => ({
    useWorkspaceScope: () => ({ kind: 'organization', slug: 'ever' }),
}));
vi.mock('sonner', () => ({ toast: toastMock }));
vi.mock('./library-client', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./library-client')>()),
    knowledgeLibraryClient: client,
}));

import { LibraryPanel } from './LibraryPanel';
import { LibraryRequestError } from './library-client';
import { noteReaderStateChange, takeReaderStateChange } from './reader-state-signal';

const refunds = libraryDoc({ id: 'refunds', title: 'Refunds', readState: 'new' });
const voice = libraryDoc({ id: 'voice', title: 'Voice', readState: 'updated' });
const weekly = libraryDoc({ id: 'weekly', title: 'Weekly' });

function page(documents = [refunds, voice, weekly], pinned: typeof documents = []) {
    const list: KbLibraryListDto = {
        documents,
        pinned,
        nextCursor: null,
        total: documents.length,
        unreadCount: 2,
    };
    return list;
}

/** The rail with something unread in Playbooks / Support. */
function unreadTree(): KbLibraryTreeDto {
    const tree = libraryTree({ hasUnread: true, unreadCount: 2 });
    tree.folders[0].hasUnread = true;
    tree.folders[0].children[0].hasUnread = true;
    return tree;
}

function renderPanel(list = page(), tree = unreadTree()) {
    const onUnreadChange = vi.fn();
    render(
        <LibraryPanel
            initial={{ list, tree, loadFailed: false }}
            onUnreadChange={onUnreadChange}
        />,
    );
    return onUnreadChange;
}

const row = (id: string) => screen.getByTestId(`library-doc-${id}`);
const badge = (id: string) => screen.queryByTestId(`library-doc-badge-${id}`)?.textContent ?? null;
const dotOf = (testId: string) =>
    screen.getByTestId(testId).querySelector('[data-unread]')?.getAttribute('data-unread');
const shelf = () =>
    [...screen.getByTestId('library-document-list').children].map((item) => {
        const rowElement = item.querySelector('[data-testid^="library-doc-title-"]');
        return rowElement?.textContent ?? `# ${item.textContent}`;
    });

beforeEach(() => {
    for (const fn of Object.values(client)) fn.mockReset();
    client.tree.mockResolvedValue(libraryTree());
    client.list.mockResolvedValue(page());
    toastMock.success.mockReset();
    toastMock.error.mockReset();
    window.localStorage.clear();
    takeReaderStateChange();
});

afterEach(cleanup);

describe('LibraryPanel — read state and pins', () => {
    it('says what is new and what changed, in words, with dots on the folders above', () => {
        const onUnreadChange = renderPanel();

        expect([badge('refunds'), badge('voice'), badge('weekly')]).toEqual([
            'badgeNew',
            'badgeUpdated',
            null,
        ]);
        expect(dotOf('library-rail-all')).toBe('true');
        expect(dotOf('library-folder-select-playbooks')).toBe('true');
        expect(dotOf('library-folder-select-support')).toBe('true');
        expect(dotOf('library-rail-unfiled')).toBe('false');
        expect(screen.getByTestId('library-unread-count').textContent).toBe(
            'unreadCount:{"count":2}',
        );
        expect(onUnreadChange).toHaveBeenLastCalledWith(true);
    });

    it('marks a row as read from the keyboard and clears the dots', async () => {
        const onUnreadChange = renderPanel();
        client.markRead.mockResolvedValue({
            documentId: 'refunds',
            readState: 'read',
            revision: 2,
            pinnedAt: null,
        });

        fireEvent.keyDown(row('refunds'), { key: 'r' });

        expect(badge('refunds')).toBeNull();
        await waitFor(() => expect(dotOf('library-rail-all')).toBe('false'));
        expect(client.markRead).toHaveBeenCalledWith('refunds');
        expect(screen.queryByTestId('library-unread-count')).toBeNull();
        expect(onUnreadChange).toHaveBeenLastCalledWith(false);
    });

    it('marks as unread only what was read, and as read only what was not', async () => {
        renderPanel();
        client.markUnread.mockResolvedValue({
            documentId: 'weekly',
            readState: 'updated',
            revision: 2,
            pinnedAt: null,
        });

        fireEvent.keyDown(row('refunds'), { key: 'R', shiftKey: true });
        fireEvent.keyDown(row('weekly'), { key: 'r' });
        expect(badge('refunds')).toBe('badgeNew');
        expect(client.markUnread).not.toHaveBeenCalled();
        expect(client.markRead).not.toHaveBeenCalled();

        fireEvent.keyDown(row('weekly'), { key: 'R', shiftKey: true });
        await waitFor(() => expect(client.markUnread).toHaveBeenCalledWith('weekly'));
        expect(badge('weekly')).toBe('badgeUpdated');
    });

    it('marks a read row as unread from its menu, and puts it back when the API refuses', async () => {
        renderPanel();
        client.markUnread.mockRejectedValue(new Error('offline'));

        fireEvent.click(screen.getByTestId('library-doc-menu-weekly'));
        const item = screen.getByTestId('library-doc-mark-weekly');
        expect(item.textContent).toBe('markUnread');
        fireEvent.click(item);

        expect(badge('weekly')).toBe('badgeUpdated');
        await waitFor(() => expect(badge('weekly')).toBeNull());
        expect(toastMock.error).toHaveBeenCalledWith('markFailed');
    });

    it('lists the pinned documents once, on top, under their own heading', () => {
        const pinnedWeekly = { ...weekly, pinnedAt: '2026-09-03T00:00:00Z' };
        renderPanel(page([refunds, voice, pinnedWeekly], [pinnedWeekly]));

        expect(shelf()).toEqual([
            '# pinnedHeading',
            'Weekly',
            '# otherDocumentsHeading',
            'Refunds',
            'Voice',
        ]);
    });

    it('pins and unpins with one key, keeping the row in focus', async () => {
        renderPanel();
        const answer = (pinnedAt: string | null) => ({
            documentId: 'voice',
            readState: 'updated',
            revision: 2,
            pinnedAt,
        });
        client.pin.mockResolvedValue(answer('2026-09-04T00:00:00Z'));
        client.unpin.mockResolvedValue(answer(null));

        row('voice').focus();
        fireEvent.keyDown(row('voice'), { key: 'p' });
        expect(shelf().slice(0, 2)).toEqual(['# pinnedHeading', 'Voice']);
        expect(document.activeElement).toBe(row('voice'));
        await waitFor(() => expect(client.pin).toHaveBeenCalledWith('voice'));

        fireEvent.keyDown(row('voice'), { key: 'p' });
        await waitFor(() => expect(client.unpin).toHaveBeenCalledWith('voice'));
        expect(shelf()).toEqual(['Refunds', 'Voice', 'Weekly']);
    });

    it('takes a refused pin back and says how to make room', async () => {
        renderPanel();
        client.pin.mockRejectedValue(new LibraryRequestError(422, 'PinLimitReached', 'x'));

        fireEvent.click(screen.getByTestId('library-doc-pin-voice'));

        await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('pinLimit:{"max":20}'));
        expect(shelf()).toEqual(['Refunds', 'Voice', 'Weekly']);
    });

    it('marks a folder as read with Shift+A and takes it back for ten seconds', async () => {
        renderPanel();
        const undo = [
            { documentId: 'refunds', markedRevision: 2, previousRevision: null },
            { documentId: 'voice', markedRevision: 2, previousRevision: 1 },
        ];
        client.markFolderRead.mockResolvedValue({ marked: 2, undo });
        client.undoFolderRead.mockResolvedValue(undefined);

        fireEvent.keyDown(screen.getByTestId('library-folder-select-playbooks'), {
            key: 'A',
            shiftKey: true,
        });

        await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
        expect(client.markFolderRead).toHaveBeenCalledWith('playbooks');
        expect([badge('refunds'), badge('voice')]).toEqual([null, null]);
        const [text, options] = toastMock.success.mock.calls[0] as [
            string,
            { duration: number; action: { label: string; onClick: () => void } },
        ];
        expect(text).toBe('folderReadToast:{"count":2}');
        expect(options.duration).toBe(10_000);
        expect(options.action.label).toBe('undo');

        options.action.onClick();
        await waitFor(() => expect(badge('refunds')).toBe('badgeNew'));
        expect(badge('voice')).toBe('badgeUpdated');
        expect(client.undoFolderRead).toHaveBeenCalledWith(undo);
    });

    it('acts once while a key is held down', async () => {
        renderPanel();
        client.pin.mockResolvedValue({
            documentId: 'voice',
            readState: 'updated',
            revision: 2,
            pinnedAt: '2026-09-04T00:00:00Z',
        });
        client.markFolderRead.mockResolvedValue({ marked: 0, undo: [] });
        const folder = screen.getByTestId('library-folder-select-playbooks');

        fireEvent.keyDown(row('voice'), { key: 'p' });
        fireEvent.keyDown(row('voice'), { key: 'p', repeat: true });
        fireEvent.keyDown(folder, { key: 'A', shiftKey: true });
        fireEvent.keyDown(folder, { key: 'A', shiftKey: true, repeat: true });

        await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('nothingUnread'));
        expect(client.pin).toHaveBeenCalledTimes(1);
        expect(client.unpin).not.toHaveBeenCalled();
        expect(client.markFolderRead).toHaveBeenCalledTimes(1);
    });

    it('offers to mark the shelf on screen, and not while a search narrows it', async () => {
        renderPanel();
        client.markFolderRead.mockResolvedValue({ marked: 0, undo: [] });

        fireEvent.change(screen.getByTestId('library-search'), { target: { value: 'ref' } });
        await waitFor(() => expect(screen.queryByTestId('library-mark-shelf-read')).toBeNull());
        fireEvent.change(screen.getByTestId('library-search'), { target: { value: '' } });

        const button = await screen.findByTestId('library-mark-shelf-read');
        expect(button.textContent).toBe('markAllRead');
        fireEvent.click(button);
        await waitFor(() => expect(client.markFolderRead).toHaveBeenCalledWith(null));
        await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('nothingUnread'));
    });

    it('keeps Mark folder as read visible, with the reason, when nothing is unread', () => {
        renderPanel(page([weekly]), libraryTree());

        fireEvent.click(screen.getByTestId('library-folder-menu-playbooks'));

        const item = screen.getByTestId('library-folder-mark-read-playbooks');
        expect(item.getAttribute('aria-disabled')).toBe('true');
        expect(item.getAttribute('title')).toBe('nothingUnread');
        fireEvent.click(item);
        expect(client.markFolderRead).not.toHaveBeenCalled();
    });

    it('lets the person unpin an archived document', async () => {
        renderPanel();
        const archived = { ...voice, status: 'archived', pinnedAt: '2026-09-03T00:00:00Z' };
        client.list.mockResolvedValue(page([archived as typeof voice]));
        client.unpin.mockResolvedValue({
            documentId: 'voice',
            readState: 'updated',
            revision: 2,
            pinnedAt: null,
        });

        fireEvent.click(screen.getByTestId('library-rail-archived'));
        fireEvent.click(await screen.findByTestId('library-archived-unpin-voice'));

        await waitFor(() => expect(client.unpin).toHaveBeenCalledWith('voice'));
        expect(screen.queryByTestId('library-archived-unpin-voice')).toBeNull();
    });

    it('loads itself again when the person comes back from a document they read', async () => {
        noteReaderStateChange();
        client.list.mockResolvedValue(page([{ ...refunds, readState: 'read' }]));

        renderPanel(page([refunds]));

        await waitFor(() => expect(badge('refunds')).toBeNull());
        expect(client.tree).toHaveBeenCalled();
    });

    it('keeps a mark made here when the person switches to the Overview and back', async () => {
        renderPanel();
        client.markFolderRead.mockResolvedValue({
            marked: 1,
            undo: [{ documentId: 'refunds', markedRevision: 2, previousRevision: null }],
        });
        fireEvent.click(screen.getByTestId('library-mark-shelf-read'));
        await waitFor(() => expect(badge('refunds')).toBeNull());
        cleanup();
        client.list.mockResolvedValue(page([{ ...refunds, readState: 'read' }]));

        renderPanel(page([refunds]));

        await waitFor(() => expect(badge('refunds')).toBeNull());
        await waitFor(() => expect(dotOf('library-rail-all')).toBe('false'));
    });

    it('stays up to date however often the person switches, while nothing else changes', async () => {
        const initial = { list: page([refunds]), tree: unreadTree(), loadFailed: false };
        render(<LibraryPanel initial={initial} />);
        cleanup();
        noteReaderStateChange();
        client.list.mockResolvedValue(page([{ ...refunds, readState: 'read' }]));

        for (let visit = 1; visit <= 2; visit += 1) {
            render(<LibraryPanel initial={initial} />);
            await waitFor(() => expect(badge('refunds')).toBeNull());
            expect(client.list).toHaveBeenCalledTimes(visit);
            cleanup();
        }
    });

    it('uses what the server sent without asking again when nothing changed', () => {
        const initial = { list: page(), tree: unreadTree(), loadFailed: false };
        for (let visit = 1; visit <= 2; visit += 1) {
            render(<LibraryPanel initial={initial} />);
            expect(badge('refunds')).toBe('badgeNew');
            cleanup();
        }

        expect(client.list).not.toHaveBeenCalled();
        expect(client.tree).not.toHaveBeenCalled();
    });

    it('keeps a pin set here when the person switches to the Overview and back', async () => {
        renderPanel();
        const pinnedAt = '2026-09-04T00:00:00Z';
        client.pin.mockResolvedValue({
            documentId: 'voice',
            readState: 'updated',
            revision: 2,
            pinnedAt,
        });
        fireEvent.click(screen.getByTestId('library-doc-pin-voice'));
        await waitFor(() => expect(client.pin).toHaveBeenCalled());
        await waitFor(() => expect(shelf()[0]).toBe('# pinnedHeading'));
        cleanup();
        const pinnedVoice = { ...voice, pinnedAt };
        client.list.mockResolvedValue(page([refunds, pinnedVoice, weekly], [pinnedVoice]));

        renderPanel();

        await waitFor(() => expect(shelf().slice(0, 2)).toEqual(['# pinnedHeading', 'Voice']));
    });
});
