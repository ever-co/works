import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { AstTemplateEntry } from '@/lib/api/agent-templates';

vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { AstTemplatesBrowser } from './AstTemplatesBrowser';

const TEMPLATES: AstTemplateEntry[] = [
    { slug: 'ceo', title: 'CEO', description: 'Keeps the goals', category: 'Leadership' },
    { slug: 'coder', title: 'Coder', description: 'Writes patches', category: 'Engineering' },
];

describe('AstTemplatesBrowser', () => {
    it.each([
        ['en', 'All (2)'],
        ['de', 'Alle (2)'],
        ['pl', 'Wszystkie (2)'],
    ])('names the filter that shows every template (%s)', (locale, label) => {
        render(
            <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
                <AstTemplatesBrowser entity="agent" entries={TEMPLATES} />
            </NextIntlClientProvider>,
        );

        expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    });
});
