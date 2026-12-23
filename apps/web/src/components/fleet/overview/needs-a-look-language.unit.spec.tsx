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
