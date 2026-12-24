import type { ReactNode } from 'react';
import type { FleetNodeView, NeedsALookItem } from '@ever-works/contracts';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { NeedsALookList } from './NeedsALookList';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/settings/fleet', () => ({ fetchFleetNeedsALookAction: vi.fn() }));

function itemWithButton(label: string): NeedsALookItem {
    return {
        id: label,
        nodeId: 'node-1',
        severity: 'warn',
        kind: 'disk-low',
        title: 'Disk is 94% full',
        detail: '',
        action: { label, route: '/fleet/computers/node-1' },
        since: '2027-01-05T02:00:00.000Z',
    };
}

it('names the buttons in German, and keeps a word it does not know', () => {
    const nodes = [{ id: 'node-1', name: 'Studio PC' }] as unknown as FleetNodeView[];
    const labels = ['Answer', 'Open', 'Show command', 'Power off…', 'Water the plants'];

    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            <NeedsALookList
                initial={{ items: labels.map(itemWithButton), partial: false }}
                initialError={null}
                nodes={nodes}
            />
        </NextIntlClientProvider>,
    );

    const buttons = screen.getAllByRole('link').map((link) => link.textContent);
    expect(buttons).toHaveLength(labels.length);
    expect(buttons).toEqual(
        expect.arrayContaining([
            'Antworten',
            'Öffnen',
            'Befehl anzeigen',
            'Ausschalten…',
            'Water the plants',
        ]),
    );
});

it('writes an item in German, with the computer it names', () => {
    const facts = { name: 'garden-pc', count: 3 };
    const item: NeedsALookItem = {
        ...itemWithButton('Open'),
        nodeId: 'node-of-another-page',
        title: 'Restarted, 3 sessions ended without a result',
        message: { code: 'sessions-ended', facts },
    };

    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            <NeedsALookList
                initial={{ items: [item], partial: false }}
                initialError={null}
                nodes={[]}
            />
        </NextIntlClientProvider>,
    );

    expect(screen.getByText('garden-pc')).toBeInTheDocument();
    expect(
        screen.getByText('Neu gestartet, 3 Sitzungen endeten ohne Ergebnis'),
    ).toBeInTheDocument();
});

it('starts an Arabic sentence from the right when it begins with a name', () => {
    const facts = { name: 'garden-pc', provider: 'Claude Code' };
    const written: NeedsALookItem = {
        ...itemWithButton('Answer'),
        detail: 'Balcony page',
        message: { code: 'session-waiting', facts },
    };
    const unknown: NeedsALookItem = { ...itemWithButton('Open'), title: 'Fan is loud' };

    render(
        <NextIntlClientProvider locale="ar" messages={localeMessages('ar')} timeZone="UTC">
            <NeedsALookList
                initial={{ items: [written, unknown], partial: false }}
                initialError={null}
                nodes={[]}
            />
        </NextIntlClientProvider>,
    );

    expect(screen.getByText(/Claude Code/)).not.toHaveAttribute('dir');
    expect(screen.getByText('Balcony page')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('Fan is loud')).toHaveAttribute('dir', 'ltr');
});
