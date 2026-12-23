import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { MoveTaskMenu } from './MoveTaskMenu';

function renderMenu() {
    const onMove = vi.fn();
    const view = render(
        <StrictMode>
            <NextIntlClientProvider locale="en" messages={messages}>
                <MoveTaskMenu targets={['todo', 'cancelled']} disabled={false} onMove={onMove} />
            </NextIntlClientProvider>
        </StrictMode>,
    );
    return { onMove, container: view.container };
}

const trigger = () => screen.getByRole('button', { name: 'Move →' });

const closeWithEscape = async () => {
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
};

const activeChoice = () => {
    const activeId = screen.getByRole('menu').getAttribute('aria-activedescendant');
    if (activeId === null) return null;
    return document.getElementById(activeId)?.textContent ?? null;
};

describe('MoveTaskMenu', () => {
    it('builds the menu only when it is asked for', async () => {
        const { container, onMove } = renderMenu();
        expect(container.querySelector('[data-headlessui-state]')).toBeNull();
        expect(trigger()).toHaveAttribute('aria-expanded', 'false');

        await userEvent.click(trigger());
        await userEvent.click(screen.getByRole('menuitem', { name: 'Cancelled' }));
        expect(onMove).toHaveBeenCalledExactlyOnceWith('cancelled');
    });

    it('opens again after it was closed', async () => {
        renderMenu();
        await userEvent.click(trigger());
        await closeWithEscape();
        expect(trigger()).toHaveFocus();

        await userEvent.click(trigger());
        expect(screen.getByRole('menu')).toBeInTheDocument();
    });

    it('keeps the arrow beside the word, closed and open', async () => {
        renderMenu();
        expect(trigger()).toHaveClass('whitespace-nowrap');

        await userEvent.click(trigger());
        await closeWithEscape();
        expect(trigger()).toHaveClass('whitespace-nowrap');
    });

    it('leaves the press to the card, so that a drag from the word moves the card', async () => {
        renderMenu();
        const press = { pointerType: 'mouse', button: 0 };
        fireEvent.pointerDown(trigger(), press);
        expect(screen.queryByRole('menu')).toBeNull();

        await userEvent.click(trigger());
        await closeWithEscape();
        fireEvent.pointerDown(trigger(), press);
        expect(screen.queryByRole('menu')).toBeNull();
    });

    it.each([
        ['{Enter}', 'To do'],
        ['{ArrowDown}', 'To do'],
        ['{ArrowUp}', 'Cancelled'],
    ])('goes to a choice when it is opened with %s', async (key, choice) => {
        renderMenu();
        trigger().focus();
        await userEvent.keyboard(key);
        expect(activeChoice()).toBe(choice);
    });
});
