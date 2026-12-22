import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { KB_DOCUMENT_CLASSES } from '@ever-works/contracts';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { libraryDoc, libraryTree } from './__tests__/library-fixtures';
import { LibraryPanel } from './LibraryPanel';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/lib/hooks/use-workspace-scope', () => ({
    useWorkspaceScope: () => ({ kind: 'organization', slug: 'ever' }),
}));

function renderLibrary(locale: string) {
    const documents = [libraryDoc({ class: 'brand' })];
    const list = { documents, nextCursor: null, total: 1, unreadCount: 0 };
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
            <LibraryPanel initial={{ list, tree: libraryTree(), loadFailed: false }} />
        </NextIntlClientProvider>,
    );
}

describe('the document types in the Library', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it.each([
        ['en', 'Brand'],
        ['de', 'Marke'],
        ['ar', 'العلامة التجارية'],
    ])('are written in %s on a document and in the filter', (locale, label) => {
        renderLibrary(locale);
        const row = screen.getByTestId('library-doc-doc-1');
        expect(within(row).getByText(label)).toBeInTheDocument();
        const filter = screen.getByTestId('library-filter-class');
        expect(within(filter).getByRole('option', { name: label })).toHaveValue('brand');
    });

    it('keep the stored value behind every option', () => {
        renderLibrary('de');
        const filter = screen.getByTestId<HTMLSelectElement>('library-filter-class');
        const values = [...filter.options].map((option) => option.value);
        const labels = [...filter.options].map((option) => option.text);
        expect(values).toEqual(['', ...KB_DOCUMENT_CLASSES]);
        expect(labels).not.toEqual(expect.arrayContaining(['brand']));
    });
});
