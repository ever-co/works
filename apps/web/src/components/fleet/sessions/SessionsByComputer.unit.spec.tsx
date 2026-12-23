import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { FleetNodeView } from '@ever-works/contracts';

vi.mock('next-intl', () => ({
    useTranslations: (namespace: string) => (key: string) => `${namespace}.${key}`,
}));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('./SessionCard', () => ({ SessionCard: () => null }));
vi.mock('./sessions.client', () => ({
    sessionsClient: { board: vi.fn(async () => new Promise(() => {})) },
}));

import SessionsByComputer from './SessionsByComputer';

it('names what a computer allows in the language of the page', () => {
    const node = {
        id: 'node-1',
        name: 'Studio desk',
        kind: 'node',
        status: 'online',
        capabilities: [],
        consents: { work: true, attend: false, manage: true, usageScan: false },
    } as unknown as FleetNodeView;

    render(<SessionsByComputer nodes={[node]} flags={{}} />);

    expect(
        screen.getByText('fleet.consents.short.work · fleet.consents.short.manage'),
    ).toBeInTheDocument();
});
