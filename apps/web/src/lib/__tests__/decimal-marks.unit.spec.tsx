import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps, ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { BudgetSummaryCard } from '@/components/budgets/BudgetSummaryCard';
import { FactRow } from '@/components/memory/FactRow';
import { formatCompactTokens } from '@/components/tasks/TaskRunChip';
import { localeMessages, localeNames, readLocaleBundle } from './locale-messages';
import { writesDecimalsWithComma } from '@/lib/utils/typed-number';

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));

function textIn(locale: string, content: ReactElement): string | null {
    const { container } = render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            {content}
        </NextIntlClientProvider>,
    );
    return container.textContent;
}

const FOUND_FACT = {
    id: 'fact-1',
    body: 'Invoices go out on the first of the month.',
    status: 'active',
    origin: 'user',
    scope: 'workspace',
    score: 0.81,
    createdAt: '2026-08-01T12:00:00.000Z',
    updatedAt: '2026-08-01T12:00:00.000Z',
} as unknown as ComponentProps<typeof FactRow>['fact'];

describe('the decimal sign of the page', () => {
    it.each([
        ['en', 825, '82.5%'],
        ['de', 825, '82,5\u00a0%'],
        ['en', 83.5, '8.4%'],
        ['de', 83.5, '8,4\u00a0%'],
    ])('is used for the share of a budget in %s: %s cents of 1,000', (locale, spent, percent) => {
        const card = (
            <BudgetSummaryCard
                summary={{
                    ownerType: 'mission',
                    ownerId: 'mission-1',
                    periodStart: '2026-05-01T00:00:00.000Z',
                    periodEnd: '2026-06-01T00:00:00.000Z',
                    currentSpendCents: spent,
                    capCents: 1_000,
                    currency: 'usd',
                    percentUsed: spent / 10,
                    allowOverage: true,
                    blocked: false,
                }}
            />
        );
        expect(textIn(locale, card)).toContain(percent);
    });

    it.each([
        ['en', '0.81'],
        ['de', '0,81'],
    ])('is used for the relevance of a fact in %s', (locale, score) => {
        const row = (
            <FactRow
                fact={FOUND_FACT}
                onEdit={vi.fn()}
                onTogglePin={vi.fn()}
                onForget={vi.fn()}
                onRestore={vi.fn()}
                onAccept={vi.fn()}
                onDiscard={vi.fn()}
            />
        );
        expect(textIn(locale, row)).toContain(score);
    });

    it.each([
        ['en', '12.4k'],
        ['de', '12.400'],
        ['fr', '12,4\u00a0k'],
    ])('is used for the tokens of a run in %s', (locale, tokens) => {
        expect(formatCompactTokens(12_400, locale)).toBe(tokens);
    });
});

/** Versions and model names, and the time of day, which Indonesian writes with a point. */
const POINT_IS_NO_DECIMAL_SIGN = new Set([
    'dashboard.about.product.license',
    'dashboard.settings.environments.fields.pipPackagesHelper',
    'dashboard.tasksPage.recurring.cronHint',
    'dashboard.workDetail.generator.modelOverridePlaceholder',
]);

const DECIMAL_POINT = /(?<![\d.])\d+\.\d{1,2}(?![\d.])/;

function textsOf(node: unknown, path = ''): [string, string][] {
    if (typeof node === 'string') return [[path, node]];
    return Object.entries(node as object).flatMap(([key, value]) => {
        const ownPath = path === '' ? key : `${path}.${key}`;
        return textsOf(value, ownPath);
    });
}

describe('the examples in the texts', () => {
    it.each(localeNames().filter(writesDecimalsWithComma))(
        'have a decimal comma in %s',
        (locale) => {
            const withPoint = textsOf(readLocaleBundle(locale))
                .filter(
                    ([path, text]) =>
                        DECIMAL_POINT.test(text) && !POINT_IS_NO_DECIMAL_SIGN.has(path),
                )
                .map(([path]) => path);
            expect(withPoint).toEqual([]);
        },
    );
});
