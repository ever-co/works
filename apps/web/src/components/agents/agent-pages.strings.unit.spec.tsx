import type { ReactElement } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

/**
 * The tabs of an Agent wrote their texts in English in their code. Each one is
 * rendered on a German page here, and none of the English texts of its group
 * may show.
 */

const { inboxState, getRunDetail, sendEmail } = vi.hoisted(() => ({
    inboxState: { messages: [], isLoading: true, error: undefined, mutate: vi.fn() },
    getRunDetail: vi.fn(),
    sendEmail: vi.fn(),
}));

vi.mock('@/app/actions/agents', () => ({
    listAgentRunsAction: vi.fn(),
    listAgentEventsAction: vi.fn(),
    getAgentRunDetailAction: getRunDetail,
    cancelAgentRunAction: vi.fn(),
    listAgentSkillsAction: vi.fn(),
    writeAgentFileAction: vi.fn(),
}));
vi.mock('@/app/actions/skills', () => ({ deleteBindingAction: vi.fn() }));
vi.mock('@/lib/hooks/use-agent-inbox', () => ({ useAgentInbox: () => inboxState }));
vi.mock('@/lib/hooks/use-inbox-stream', () => ({ useInboxStream: vi.fn() }));
vi.mock('@/app/[locale]/(dashboard)/agents/[id]/inbox/compose/actions', () => ({
    sendAgentEmailAction: sendEmail,
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('./AgentEmailDraftActions', () => ({ AgentEmailDraftActions: () => null }));

import type { EmailMessageDetail } from '@/lib/api/email-addresses';
import { AgentActivityClient } from './AgentActivityClient';
import { AgentInboxPanel } from './AgentInboxPanel';
import { AgentSkillsClient } from './AgentSkillsClient';
import { Composer } from './Composer';
import { MessageDetail } from './MessageDetail';

type Group = 'activity' | 'agentInbox' | 'skillBindings';
type Texts = { [key: string]: string | Texts };

const AT = '2026-01-01T12:00:00.000Z';

function renderIn(locale: string, element: ReactElement) {
    return render(
        <NextIntlClientProvider
            locale={locale}
            messages={localeMessages(locale)}
            timeZone="Etc/UTC"
        >
            {element}
        </NextIntlClientProvider>,
    );
}

function pairs(english: Texts, german: Texts): Array<[string, string]> {
    return Object.keys(english).flatMap((key) => {
        const text = english[key];
        const translated = german[key];
        if (typeof text === 'string') return [[text, String(translated)] as [string, string]];
        return pairs(text, translated as Texts);
    });
}

/** The plain English texts of a group that German spells differently. */
function englishOnly(group: Group): string[] {
    const english = localeMessages('en').dashboard.agentsPage[group] as unknown as Texts;
    const german = localeMessages('de').dashboard.agentsPage[group] as unknown as Texts;
    return pairs(english, german)
        .filter(([text, translated]) => text !== translated && !/[{<]/.test(text))
        .map(([text]) => text);
}

function shownTexts(container: HTMLElement): string[] {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const texts: string[] = [];
    while (walker.nextNode()) {
        texts.push((walker.currentNode.textContent ?? '').trim());
    }
    return texts;
}

function expectNoEnglish(container: HTMLElement, group: Group) {
    const english = new Set(englishOnly(group));
    expect(english.size).toBeGreaterThan(0);
    expect(shownTexts(container).filter((text) => english.has(text))).toEqual([]);
}

function run(overrides: Record<string, unknown> = {}) {
    return {
        id: 'run-1',
        status: 'completed',
        triggerKind: 'heartbeat',
        startedAt: AT,
        finishedAt: AT,
        durationMs: 12_345,
        summary: null,
        errorMessage: null,
        taskId: 'task-1',
        createdAt: AT,
        ...overrides,
    };
}

function event(actionType: string) {
    return { id: actionType, actionType, details: null, createdAt: AT };
}

function email(overrides: Partial<EmailMessageDetail> = {}): EmailMessageDetail {
    return {
        id: 'mail-1',
        direction: 'inbound',
        from: 'maria@example.com',
        subject: 'Rechnung',
        status: 'received',
        deliveryStatus: null,
        receivedAt: AT,
        sentAt: null,
        createdAt: AT,
        toAddresses: ['agent@example.com'],
        ccAddresses: ['team@example.com'],
        bodyText: 'Hallo',
        bodyHtml: null,
        pluginId: 'postmark',
        ...overrides,
    } as EmailMessageDetail;
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe('Agent tabs on a German page', () => {
    it('shows the Activity table, its events and the details of a run in German', async () => {
        getRunDetail.mockResolvedValue({
            ...run(),
            chatMessageId: 'message-1',
            memorySessionId: 'session-1',
            logs: [],
        });
        const { container } = renderIn(
            'de',
            <AgentActivityClient
                agentId="agent-1"
                initial={{ data: [run()], meta: { total: 40, limit: 25, offset: 0 } }}
                initialEvents={[
                    event('agent_paused'),
                    event('agent_budget_exceeded'),
                    event('agent_run_triggered'),
                ]}
            />,
        );
        await userEvent.click(document.getElementById('run-run-1') as HTMLElement);
        await waitFor(() => expect(screen.getByText('session-1')).toBeInTheDocument());

        expectNoEnglish(container, 'activity');
        expect(screen.getByText('Pausiert')).toBeInTheDocument();
        expect(container).toHaveTextContent('12,3');
        expect(container).not.toHaveTextContent('budget exceeded');
        expect(container).not.toHaveTextContent('completed');
    });

    it('shows an empty Activity table in German', () => {
        const { container } = renderIn(
            'de',
            <AgentActivityClient
                agentId="agent-1"
                initial={{ data: [], meta: { total: 0, limit: 25, offset: 0 } }}
            />,
        );

        expectNoEnglish(container, 'activity');
    });

    it('shows the list of emails in German, with and without messages', () => {
        const list = renderIn(
            'de',
            <AgentInboxPanel
                agentId="agent-1"
                initialMessages={[email(), email({ id: 'mail-2', direction: 'outbound' })]}
            />,
        );
        expectNoEnglish(list.container, 'agentInbox');
        expect(list.container).not.toHaveTextContent('Inbound');
        list.unmount();

        const empty = renderIn('de', <AgentInboxPanel agentId="agent-1" initialMessages={[]} />);
        expectNoEnglish(empty.container, 'agentInbox');
    });

    it('shows one email in German', () => {
        const { container } = renderIn('de', <MessageDetail agentId="agent-1" message={email()} />);

        expectNoEnglish(container, 'agentInbox');
        expect(container).not.toHaveTextContent('From:');
        expect(container).not.toHaveTextContent('inbound');
    });

    it('shows the form for a new email in German, and that it was sent', async () => {
        sendEmail.mockResolvedValue({ ok: true, providerMessageId: 'provider-1' });
        const { container } = renderIn('de', <Composer agentId="agent-1" />);
        expectNoEnglish(container, 'agentInbox');

        await userEvent.click(screen.getByRole('button'));

        await waitFor(() => expect(container).toHaveTextContent('provider-1'));
        expect(container).not.toHaveTextContent('Sent');
    });

    it('names the target of a Skill binding in German', () => {
        const skill = { id: 'skill-1', slug: 'review', title: 'Prüfen', version: '1.0.0' };
        const { container } = renderIn(
            'de',
            <AgentSkillsClient
                agentId="agent-1"
                initial={{
                    data: [
                        { bindingId: 'b-1', priority: 5, targetType: 'agent', skill },
                        { bindingId: 'b-2', priority: 7, targetType: 'tenant', skill },
                    ],
                }}
            />,
        );

        expectNoEnglish(container, 'skillBindings');
        expect(container).not.toHaveTextContent('tenant');
        expect(container).not.toHaveTextContent('binding');
    });
});

describe('Agent tabs on an English page', () => {
    it('says one run and several runs with the right form', () => {
        const { container } = renderIn(
            'en',
            <AgentActivityClient
                agentId="agent-1"
                initial={{ data: [run()], meta: { total: 1, limit: 25, offset: 0 } }}
                initialEvents={[event('agent_paused'), event('agent_something_new')]}
            />,
        );

        expect(container).toHaveTextContent('1 run total');
        expect(container).toHaveTextContent('Agent paused');
        expect(container).toHaveTextContent('Agent event: something new');
    });
});
