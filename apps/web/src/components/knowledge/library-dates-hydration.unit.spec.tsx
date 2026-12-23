import { act, type ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { LibraryDocumentRow } from './LibraryDocumentRow';
import { libraryDoc } from './__tests__/library-fixtures';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));

const row = (
    <NextIntlClientProvider locale="ja" messages={localeMessages('ja')}>
        <LibraryDocumentRow
            document={libraryDoc({ revisionAt: '2026-12-22T19:00:00.000Z' })}
            selected={false}
            onToggleSelect={vi.fn()}
            onFile={vi.fn()}
            onArchive={vi.fn()}
            onExport={vi.fn()}
        />
    </NextIntlClientProvider>
);

afterEach(() => {
    vi.unstubAllEnvs();
});

it('shows the visitor the day of their own zone, without a mismatch to the server page', async () => {
    vi.stubEnv('TZ', 'Europe/Berlin');
    const container = document.createElement('div');
    container.innerHTML = renderToString(row);

    vi.stubEnv('TZ', 'Asia/Tokyo');
    const onRecoverableError = vi.fn();
    await act(async () => {
        hydrateRoot(container, row, { onRecoverableError });
    });

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container).toHaveTextContent('2026年12月23日');
});
