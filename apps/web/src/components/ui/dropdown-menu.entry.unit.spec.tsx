import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from './dropdown-menu';

afterEach(cleanup);

async function openMenuWith(entry: React.ReactNode): Promise<HTMLElement> {
    render(
        <DropdownMenu>
            <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
            <DropdownMenuContent>{entry}</DropdownMenuContent>
        </DropdownMenu>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }));
    return screen.findByRole('menuitem');
}

describe('DropdownMenuItem', () => {
    // A browser centres the text of a button, which shows as soon as the text needs two lines.
    it('starts a text on two lines where the page starts', async () => {
        const entry = await openMenuWith(<DropdownMenuItem>Quelle erneut prüfen</DropdownMenuItem>);
        expect(entry.tagName).toBe('BUTTON');
        expect(entry).toHaveClass('text-start');
    });

    it('does the same for an entry that is a link', async () => {
        const entry = await openMenuWith(
            <DropdownMenuItem asChild>
                <a href="https://example.com/items">Quelle erneut prüfen</a>
            </DropdownMenuItem>,
        );
        expect(entry.tagName).toBe('A');
        expect(entry).toHaveClass('text-start');
    });

    // A long text would squeeze the icon and so start further out than the texts of the other entries.
    it('keeps the icon at its size beside a long text', async () => {
        const entry = await openMenuWith(
            <DropdownMenuItem>
                <svg />
                Quelle erneut prüfen
            </DropdownMenuItem>,
        );
        expect(entry).toHaveClass('[&>svg]:shrink-0');
    });

    it('lets an entry choose another side', async () => {
        const entry = await openMenuWith(
            <DropdownMenuItem className="text-center">Mehr</DropdownMenuItem>,
        );
        expect(entry).toHaveClass('text-center');
        expect(entry).not.toHaveClass('text-start');
    });
});
