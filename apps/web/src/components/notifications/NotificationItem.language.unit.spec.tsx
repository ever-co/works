import { expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { NotificationText } from '@ever-works/contracts';
import type { Notification } from '@/lib/api/notifications';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { NotificationItem } from './NotificationItem';

const STORED: Notification = {
    id: 'n1',
    userId: 'u1',
    type: 'warning',
    category: 'ai_credits',
    title: 'Budget at 90%',
    message: 'this Work has used 4600 / 5000 USD cents this period.',
    actionUrl: '/works/w1/settings/budgets-usage',
    actionLabel: 'Manage budgets',
    isRead: false,
    isDismissed: false,
    isPersistent: false,
    createdAt: '2026-12-01T10:00:00.000Z',
};

const BUDGET: NotificationText = {
    title: 'budgetNear',
    message: 'budgetWork',
    action: 'manageBudgets',
    values: {
        percent: { percent: 90 },
        spent: { cents: 4600, currency: 'usd' },
        cap: { cents: 5000, currency: 'usd' },
    },
};

function shown(locale: string, text?: NotificationText): string {
    const { container } = render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
            <NotificationItem
                notification={{ ...STORED, metadata: { workId: 'w1', text } }}
                onMarkAsRead={vi.fn()}
                onDismiss={vi.fn()}
                onNavigate={vi.fn()}
                dismissLabel="x"
            />
        </NextIntlClientProvider>,
    );
    // Intl puts no-break spaces into amounts.
    return (container.textContent ?? '').replace(/\u00a0/g, ' ');
}

it('is written in the language of the reader, with amounts written that way too', () => {
    const text = shown('de', BUDGET);

    expect(text).toContain('Budget zu 90 % verbraucht');
    expect(text).toContain(
        'Dieses Work hat in diesem Monat 46,00 $ von 50,00 $ seines Budgets verbraucht.',
    );
    expect(text).toContain('Budgets verwalten');
});

it('writes the reason of a failure in the same language, and keeps names', () => {
    const text = shown('de', {
        title: 'agentTaskFailed',
        message: 'agentTaskFailed',
        action: 'openTask',
        values: { agent: 'Nova', task: 'Fix {login}', reason: { phrase: 'budgetUsedUp' } },
    });

    expect(text).toContain(
        'Nova konnte die Aufgabe „Fix {login}“ nicht abschließen: das Budget ist aufgebraucht.',
    );
});

it('writes numbers and days the way the language does', () => {
    const text = shown('de', {
        title: 'paygNear',
        message: 'paygNearUntil',
        action: 'managePayg',
        values: {
            percent: { percent: 80 },
            used: { number: 4000 },
            cap: { number: 5000 },
            date: { date: '2026-10-01' },
        },
    });

    expect(text).toContain('4.000');
    expect(text).toContain('5.000');
    expect(text).toContain('1. Oktober 2026');
});

it.each<[string, NotificationText | undefined]>([
    ['was stored before the keys', undefined],
    ['names a sentence this build does not have', { ...BUDGET, message: 'fromTheFuture' }],
    ['names something other than a sentence', { ...BUDGET, message: 'messages.budgetWork' }],
    [
        'has a day that is none',
        { ...BUDGET, message: 'trialEnding', values: { plan: 'Pro', date: { date: '?' } } },
    ],
    ['misses a value', { ...BUDGET, values: { percent: { percent: 90 } } }],
])('keeps the English message when the notification %s', (_name, text) => {
    expect(shown('de', text)).toContain(STORED.message);
});
