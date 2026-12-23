import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { FleetNodeView } from '@ever-works/contracts';
import hebrew from '../../../../messages/he.json';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/components/ui/tooltip', () => ({
    Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
const roots = {
    nodeId: 'node-1',
    platform: 'linux',
    separator: '/',
    roots: [{ id: 'd', kind: 'listed', label: '/srv/uploads', path: '/srv/uploads' }],
    refused: 0,
};
vi.mock('@/lib/api/browser-api', () => ({
    applyBrowserWorkspaceScope: (url: string) => url,
    browserApiFetch: vi.fn((url: string) =>
        url.includes('/roots')
            ? Promise.resolve(new Response(JSON.stringify(roots), { status: 200 }))
            : new Promise(() => {}),
    ),
}));

import FilesTab from './FilesTab';

it('keeps a shared folder readable at the end of a Hebrew sentence', async () => {
    const node = {
        id: 'node-1',
        name: 'Studio desk',
        kind: 'node',
        status: 'online',
        capabilities: [],
    } as unknown as FleetNodeView;

    render(
        <NextIntlClientProvider locale="he" messages={hebrew} timeZone="UTC">
            <FilesTab node={node} flags={{}} />
        </NextIntlClientProvider>,
    );

    const footer = await screen.findByTestId('fleet-files-footer');
    expect(footer.textContent).toContain('\u2066/srv/uploads\u2069');
});
