import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type {
    ComposioTrigger,
    ComposioTriggerType,
} from '@/lib/api/plugins-capabilities/composio-triggers';

const actions = vi.hoisted(() => ({
    createComposioTrigger: vi.fn(),
    deleteComposioTrigger: vi.fn(),
    listComposioConnectedAccounts: vi.fn(),
    listComposioToolkits: vi.fn(),
    listComposioTriggers: vi.fn(),
    listComposioTriggerTypes: vi.fn(),
}));

vi.mock('@/app/actions/plugins', () => actions);
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));
vi.mock('@/components/ui/show-datetime', () => ({
    useDateTimeText: () => (date: string) => date,
}));

import { ComposioTriggersPanel } from './ComposioTriggersPanel';

const messages = localeMessages('en');
const texts = messages.dashboard.plugins.composio.triggers;

const slackMessage: ComposioTriggerType = {
    slug: 'SLACK_RECEIVE_MESSAGE',
    name: 'New message',
    needsWebhookSetup: false,
    fields: [
        { name: 'channel', label: 'Channel', kind: 'text', required: true },
        { name: 'thread', label: 'Thread', kind: 'text', required: false },
    ],
};

const added: ComposioTrigger = {
    id: 'sub-1',
    toolkitSlug: 'SLACK',
    triggerSlug: 'SLACK_RECEIVE_MESSAGE',
    composioTriggerId: 'tg_1',
    composioConnectedAccountId: 'ca_1',
    enabled: true,
    deliveriesReceived: 0,
    deliveriesRejected: 0,
    createdAt: '2026-12-28T09:00:00.000Z',
};

function answer(data: unknown) {
    return { success: true, data };
}

async function openDialog(props: Parameters<typeof ComposioTriggersPanel>[0] = {}) {
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <ComposioTriggersPanel {...props} />
        </NextIntlClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: texts.add }));
    return within(await screen.findByRole('dialog'));
}

async function chooseTheEvent(dialog: Awaited<ReturnType<typeof openDialog>>) {
    fireEvent.click(await dialog.findByTestId('composio-trigger-event-trigger'));
    fireEvent.click(dialog.getByRole('option', { name: /New message/ }));
}

beforeEach(() => {
    actions.listComposioTriggers.mockResolvedValue(answer([]));
    actions.listComposioToolkits.mockResolvedValue(answer([{ slug: 'slack', name: 'Slack' }]));
    actions.listComposioTriggerTypes.mockResolvedValue(answer([slackMessage]));
    actions.listComposioConnectedAccounts.mockResolvedValue(
        answer([
            { id: 'ca_1', status: 'ACTIVE', toolkitSlug: 'slack' },
            { id: 'ca_2', status: 'EXPIRED', toolkitSlug: 'slack' },
        ]),
    );
});

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('adding a Composio trigger', () => {
    it('asks for what the event needs and shows the new trigger at once', async () => {
        actions.createComposioTrigger.mockResolvedValue(answer(added));
        const dialog = await openDialog();
        await chooseTheEvent(dialog);

        fireEvent.click(dialog.getByRole('button', { name: texts.dialog.save }));
        expect(dialog.getByText(texts.dialog.missing)).toBeInTheDocument();
        expect(dialog.getByLabelText('Channel')).toHaveFocus();
        expect(actions.createComposioTrigger).not.toHaveBeenCalled();

        fireEvent.change(dialog.getByLabelText('Channel'), { target: { value: 'C123' } });
        fireEvent.click(dialog.getByRole('button', { name: texts.dialog.save }));

        expect(await screen.findByText('SLACK_RECEIVE_MESSAGE')).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(actions.listComposioTriggerTypes).toHaveBeenCalledWith('slack');
        expect(actions.createComposioTrigger).toHaveBeenCalledWith({
            toolkitSlug: 'slack',
            triggerSlug: 'SLACK_RECEIVE_MESSAGE',
            composioConnectedAccountId: 'ca_1',
            config: { channel: 'C123' },
        });
    });

    it('keeps what was typed when Composio says no', async () => {
        actions.createComposioTrigger.mockResolvedValue({
            success: false,
            error: 'No such channel',
        });
        const dialog = await openDialog();
        await chooseTheEvent(dialog);

        fireEvent.change(dialog.getByLabelText('Channel'), { target: { value: 'C404' } });
        fireEvent.click(dialog.getByRole('button', { name: texts.dialog.save }));

        expect(await dialog.findByText(texts.dialog.refused)).toBeInTheDocument();
        expect(dialog.getByText('No such channel')).toBeInTheDocument();
        expect(dialog.getByLabelText('Channel')).toHaveValue('C404');
    });

    it('does not offer a second trigger for the same event', async () => {
        actions.listComposioTriggers.mockResolvedValue(answer([added]));
        const dialog = await openDialog();
        await chooseTheEvent(dialog);

        expect(dialog.getByText(texts.dialog.alreadyAdded)).toBeInTheDocument();
        expect(dialog.getByRole('button', { name: texts.dialog.save })).toBeDisabled();
    });

    it('leads to the connections when no account is connected', async () => {
        actions.listComposioConnectedAccounts.mockResolvedValue(answer([]));
        const dialog = await openDialog();

        fireEvent.click(await dialog.findByRole('button', { name: texts.dialog.connectAccount }));

        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('says where to send the webhooks while their secret is missing', async () => {
        await openDialog({ apiBaseUrl: 'https://api.example.com', hasWebhookSecret: false });

        expect(screen.getByText(texts.webhookSecretMissing)).toBeInTheDocument();
        expect(
            screen.getByText('https://api.example.com/api/plugins/composio/webhook'),
        ).toBeInTheDocument();
    });
});
