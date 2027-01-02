import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ItemData } from '@/lib/api/types-only';
import { localeMessages } from '@/lib/__tests__/locale-messages';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
    Link: ({ children }: { children?: ReactNode }) => <a>{children}</a>,
}));
vi.mock('@/app/actions/dashboard/items', () => ({
    updateItem: vi.fn(),
    removeItem: vi.fn(),
    captureScreenshot: vi.fn(),
    checkItemHealth: vi.fn(),
}));
// The menu renders inline, so the test opens the dialog the way a click on "Edit content" does.
vi.mock('@/components/ui/dropdown-menu', () => ({
    DropdownMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropdownMenuTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropdownMenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropdownMenuItem: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
        <button type="button" onClick={onClick}>
            {children}
        </button>
    ),
}));
vi.mock('./MarkdownBodyField', () => ({ MarkdownBodyField: () => null }));
vi.mock('./ScreenshotProviderDialog', () => ({ ScreenshotProviderDialog: () => null }));

import { ItemActions } from './ItemActions';

const item = { slug: 'acme', name: 'Acme', featured: false } as ItemData;

describe('ItemActions, Edit content', () => {
    it('says which file the text is written to', () => {
        render(
            <NextIntlClientProvider locale="en" messages={localeMessages('en')} timeZone="UTC">
                <ItemActions item={item} />
            </NextIntlClientProvider>,
        );
        fireEvent.click(screen.getByRole('button', { name: 'Edit content' }));

        expect(screen.getByRole('dialog').textContent).toContain(
            'Written to <slug>.md in the data repository.',
        );
    });
});
