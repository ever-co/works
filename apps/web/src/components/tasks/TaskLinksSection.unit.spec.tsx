import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

const addTaskLinkAction = vi.fn();
const removeTaskLinkAction = vi.fn();
const findTasksToLinkAction = vi.fn();
vi.mock('@/app/actions/task-links', () => ({
    addTaskLinkAction: (...args: unknown[]) => addTaskLinkAction(...args),
    removeTaskLinkAction: (...args: unknown[]) => removeTaskLinkAction(...args),
    findTasksToLinkAction: (...args: unknown[]) => findTasksToLinkAction(...args),
}));
const refresh = vi.fn();
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ refresh }),
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));

import type { TaskLink, TaskLinks } from '@/lib/api/task-links.shared';
import { TaskLinksSection } from './TaskLinksSection';

const PRICES: TaskLink = {
    id: 'block-1',
    kind: 'blocked-by',
    heldByTaskId: 't-1',
    task: { id: 't-2', slug: 'T-2', title: 'Publish the prices', status: 'todo' },
    canRemove: true,
};
const NEWSLETTER: TaskLink = {
    id: 'block-2',
    kind: 'blocks',
    heldByTaskId: 't-4',
    task: { id: 't-4', slug: 'T-4', title: 'Send the newsletter', status: 'done' },
    canRemove: true,
};

function show(state: TaskLinks | null) {
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <TaskLinksSection taskId="t-1" taskSlug="T-1" state={state} />
        </NextIntlClientProvider>,
    );
}
const click = (element: HTMLElement) =>
    act(async () => {
        fireEvent.click(element);
    });

describe('TaskLinksSection', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('names what blocks the Task and what waits for it, and opens each of them', () => {
        show({ links: [NEWSLETTER, PRICES], hiddenBlockers: 1, canAdd: true });

        const headings = screen.getAllByRole('heading', { level: 3 });
        expect(headings.map((heading) => heading.textContent)).toEqual(['Blocked by', 'Blocks']);
        expect(screen.getByRole('link', { name: 'Publish the prices' })).toHaveAttribute(
            'href',
            '/tasks/t-2',
        );
        expect(screen.getByTestId('task-links-hidden')).toHaveTextContent(
            'also waits for 1 Task you cannot open',
        );
    });

    it('removes a link on the Task that holds it', async () => {
        show({ links: [NEWSLETTER], hiddenBlockers: 0, canAdd: true });
        removeTaskLinkAction.mockResolvedValue({ ok: true });

        await click(screen.getByRole('button', { name: 'Remove the link to T-4' }));
        expect(removeTaskLinkAction).toHaveBeenCalledWith({
            id: 'block-2',
            kind: 'blocks',
            heldByTaskId: 't-4',
        });
        expect(refresh).toHaveBeenCalled();
    });

    it('offers no change to somebody who only reads', () => {
        show({ links: [{ ...PRICES, canRemove: false }], hiddenBlockers: 0, canAdd: false });
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('explains a circle and leaves the dialog open', async () => {
        show({ links: [PRICES], hiddenBlockers: 0, canAdd: true });
        findTasksToLinkAction.mockResolvedValue({
            ok: true,
            tasks: [
                PRICES.task,
                { id: 't-3', slug: 'T-3', title: 'Open the shop', status: 'todo' },
            ],
            hasMore: false,
        });
        addTaskLinkAction.mockResolvedValue({ ok: false, reason: 'circle' });

        await click(screen.getByTestId('task-links-add'));
        const dialog = await screen.findByRole('dialog');
        const shop = await within(dialog).findByText('Open the shop');
        expect(within(dialog).queryByText('Publish the prices')).toBeNull();

        await click(shop);
        expect(addTaskLinkAction).toHaveBeenCalledWith('t-1', 'blocked-by', 't-3');
        expect(within(dialog).getByRole('alert')).toHaveTextContent('wait for each other');
    });

    it('says when the links did not load and reads them again', async () => {
        show(null);
        expect(screen.getByRole('alert')).toHaveTextContent('did not load');
        await click(screen.getByRole('button', { name: 'Try again' }));
        expect(refresh).toHaveBeenCalled();
    });
});
