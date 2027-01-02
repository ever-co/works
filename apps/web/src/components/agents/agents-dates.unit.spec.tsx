import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';
import type { AgentBudgetSnapshot } from '@/lib/api/agents';
import type { EmailMessageDetail } from '@/lib/api/email-addresses';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { AgentTerminalClient } from '@/components/terminal/AgentTerminalClient';
import { AgentBudgetsClient } from './AgentBudgetsClient';
import { MessageDetail } from './MessageDetail';

vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/app/actions/agents', () => ({}));
vi.mock('@/components/terminal/TerminalPane', () => ({ TerminalPane: () => null }));

const NOON = '2026-08-01T12:00:00.000Z';
const GERMAN_DATE_AND_TIME = /\d{2}\.0[78]\.2026, \d{2}:\d{2}/;

const BUDGET: AgentBudgetSnapshot = {
    currentSpendCents: 1250,
    capCents: 5000,
    intervalUnit: 'month',
    periodStart: '2026-08-01T00:00:00.000Z',
    periodEnd: '2026-09-01T00:00:00.000Z',
    currency: 'USD',
};

const MESSAGE = {
    id: 'message-1',
    direction: 'inbound',
    from: 'ada@example.com',
    toAddresses: ['nova@example.com'],
    subject: 'Quarterly numbers',
    bodyText: 'The numbers of the third quarter are ready.',
    bodyHtml: null,
    pluginId: 'postmark',
    receivedAt: NOON,
    createdAt: NOON,
} as unknown as EmailMessageDetail;

function renderInGerman(node: ReactElement) {
    return render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
            {node}
        </NextIntlClientProvider>,
    );
}

describe('the dates on a German Agent', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('shows the days its budget covers, also west of UTC', () => {
        vi.stubEnv('TZ', 'America/New_York');
        const { container } = renderInGerman(<AgentBudgetsClient agentId="a-1" initial={BUDGET} />);
        expect(container).toHaveTextContent('1. Aug. 2026 → 1. Sept. 2026');
    });

    it('shows when an email arrived', () => {
        const { container } = renderInGerman(<MessageDetail agentId="a-1" message={MESSAGE} />);
        expect(container.textContent).toMatch(GERMAN_DATE_AND_TIME);
    });

    it('shows when each terminal session was opened', () => {
        const run = {
            id: 'run-1',
            createdAt: NOON,
            triggerKind: 'manual',
            status: 'completed',
            summary: null,
        } as const;
        renderInGerman(<AgentTerminalClient agentId="a-1" runs={[run]} initialRunId={null} />);
        const option = screen.getByRole('option', { name: GERMAN_DATE_AND_TIME });
        expect(option).toHaveValue('run-1');
    });
});
