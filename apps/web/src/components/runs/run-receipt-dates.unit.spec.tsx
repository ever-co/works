import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import type { RunReceipt } from '@ever-works/contracts';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { RunReceiptPanel } from './RunReceiptPanel';

const RECEIPT: RunReceipt = {
    row: {
        id: 'run-1',
        agentId: 'agent-1',
        agentName: 'Research',
        agentArchived: false,
        triggerKind: 'heartbeat',
        status: 'completed',
        startedAt: '2026-09-08T09:12:00.000Z',
        createdAt: '2026-09-08T09:11:59.000Z',
        finishedAt: '2026-09-08T09:42:00.000Z',
        durationMs: 1_800_000,
        costCents: 94,
        totalTokens: 1200,
        summary: null,
        errorMessage: null,
        currentActivity: null,
        taskId: null,
        taskTitle: null,
        missionId: null,
        missionTitle: null,
        workId: null,
        workName: null,
        scheduleKey: null,
        awaitingInput: false,
        queuedReason: null,
        attentionReason: null,
    },
    cost: {
        settledCents: 94,
        meteredCents: 94,
        soFar: false,
        creditsDebited: 38,
        detailRetained: true,
        tokens: { input: null, output: null, cacheRead: null, cacheWrite: null, total: 1200 },
        lines: [],
    },
    counts: { messages: 4, toolCalls: 7, filesTouched: 0 },
    filesTouched: [],
    captureTruncated: false,
    knowledge: [],
};

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/runs', () => ({
    getRunReceiptAction: () => Promise.resolve(RECEIPT),
}));

describe('when a run started, on its receipt', () => {
    it.each([
        ['en', 'Sep 8, 06:12 PM'],
        ['de', '8. Sept., 18:12'],
        ['ja', '9月8日 18:12'],
    ])(
        'reads in the language of the page and in the chosen time zone: %s',
        async (locale, shown) => {
            render(
                <NextIntlClientProvider locale={locale} messages={localeMessages(locale)}>
                    <RunReceiptPanel runId="run-1" timeZone="Asia/Tokyo" onClose={vi.fn()} />
                </NextIntlClientProvider>,
            );
            const header = await screen.findByTestId('run-receipt-header');
            expect(header.querySelector('time')).toHaveTextContent(shown);
        },
    );
});
