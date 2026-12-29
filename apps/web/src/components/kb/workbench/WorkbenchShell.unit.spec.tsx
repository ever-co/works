import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, ...rest }: { children: ReactNode; href: string }) => (
        <a {...rest}>{children}</a>
    ),
}));

import { WorkbenchShell } from './WorkbenchShell';

it('shows an open document in place of the list on a phone, with the way back', () => {
    render(
        <WorkbenchShell
            left="list"
            center="document"
            backToList={{ href: '/works/w1/kb', label: 'All documents' }}
        />,
    );
    const back = screen.getByRole('link', { name: 'All documents' });
    expect(back.getAttribute('href')).toBe('/works/w1/kb');
    expect(back).toHaveClass('md:hidden');
    expect(screen.getByTestId('kb-workbench-left')).toHaveClass('hidden', 'md:block');
});

it('always shows the list while nothing of it is open', () => {
    render(<WorkbenchShell left="list" center="hint" />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByTestId('kb-workbench-left')).not.toHaveClass('hidden');
});
