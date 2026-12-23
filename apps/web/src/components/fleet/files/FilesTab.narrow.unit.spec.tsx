import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { FleetNodeView } from '@ever-works/contracts';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'ru',
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/components/ui/tooltip', () => ({
    Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/lib/api/browser-api', () => ({
    applyBrowserWorkspaceScope: (url: string) => url,
    browserApiFetch: vi.fn(async () => new Promise(() => {})),
}));

import FilesTab from './FilesTab';

it('keeps the choice of a folder inside the page when its name is long', () => {
    const node = {
        id: 'node-1',
        name: 'Studio desk',
        kind: 'node',
        status: 'online',
        capabilities: [],
    } as unknown as FleetNodeView;

    render(<FilesTab node={node} flags={{}} />);

    const choice = screen.getByTestId('fleet-files-root');
    expect(choice).toHaveClass('min-w-0');
    expect(choice.closest('label')).toHaveClass('max-w-full');
});
