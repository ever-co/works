import { cleanup, render, screen } from '@testing-library/react';
import { Command } from 'cmdk';
import { CircleCheck } from 'lucide-react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PaletteRow } from './PaletteRow';
import type { PaletteRow as PaletteRowModel } from './registry/sections';

beforeAll(() => {
    // jsdom has no scrollIntoView, and cmdk calls it for the selected row.
    Element.prototype.scrollIntoView = vi.fn();
});

afterEach(cleanup);

function renderRow(row: Partial<PaletteRowModel>) {
    const session: PaletteRowModel = {
        key: 'recent-session:s-1',
        icon: CircleCheck,
        title: 'Fix the broken links',
        subtitle: null,
        badge: null,
        action: { type: 'screen', href: '/fleet/sessions/s-1' },
        filter: null,
        ...row,
    };

    render(
        <NextIntlClientProvider locale="en" messages={{}}>
            <Command>
                <Command.List>
                    <PaletteRow row={session} onActivate={vi.fn()} />
                </Command.List>
            </Command>
        </NextIntlClientProvider>,
    );
}

describe('the title of a palette row', () => {
    it('keeps the start of an English session name before an Arabic state', () => {
        renderRow({ title: 'Fix the broken links · خاملة', name: 'Fix the broken links' });

        expect(screen.getByText('Fix the broken links · خاملة')).toHaveAttribute('dir', 'ltr');
    });

    it('keeps the reading order of the page for a translated text with an English word', () => {
        renderRow({ title: 'Work جديد' });

        expect(screen.getByText('Work جديد')).not.toHaveAttribute('dir');
    });
});

describe('the start of a meeting', () => {
    it('is written like every other date of the app, on the clock of the reader', () => {
        const startsAt = '2026-12-21T17:05Z';
        renderRow({ title: 'Weekly check', subtitle: 'Meetings', startsAt });

        const onMyClock = new Date(startsAt).toLocaleString('en', {
            dateStyle: 'medium',
            timeStyle: 'short',
        });
        expect(screen.getByText(`Meetings · ${onMyClock}`)).toBeInTheDocument();
    });
});
