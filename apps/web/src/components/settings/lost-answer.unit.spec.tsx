import type { ReactElement, ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Environment } from '@/lib/api/environments';
import type { WebhookSubscription } from '@/lib/api/webhooks';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const webhooks = vi.hoisted(() => ({
    createWebhook: vi.fn(),
    deleteWebhook: vi.fn(),
    listWebhookDeliveries: vi.fn(),
    listWebhooks: vi.fn(),
    redeliverWebhook: vi.fn(),
    rotateWebhookSecret: vi.fn(),
    testWebhook: vi.fn(),
    updateWebhook: vi.fn(),
}));
const environments = vi.hoisted(() => ({
    createEnvironmentAction: vi.fn(),
    deleteEnvironmentAction: vi.fn(),
    publishEnvironmentAction: vi.fn(),
    updateEnvironmentAction: vi.fn(),
}));
const emails = vi.hoisted(() => ({
    createEmailAddressAction: vi.fn(),
    removeEmailAddressAction: vi.fn(),
    sendEmailAddressVerificationAction: vi.fn(),
    setEmailAddressDisabledAction: vi.fn(),
}));
const keys = vi.hoisted(() => ({
    createApiKey: vi.fn(),
    createIntegrationKey: vi.fn(),
    revokeApiKey: vi.fn(),
    rotateApiKey: vi.fn(),
}));
const members = vi.hoisted(() => ({
    inviteToOrganizationAction: vi.fn(),
    listOrgMembersAction: vi.fn(),
    removeOrgMemberAction: vi.fn(),
    revokeOrgInvitationAction: vi.fn(),
}));
const preferences = vi.hoisted(() => ({ setProfileTimezone: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('@/app/actions/webhooks', () => webhooks);
vi.mock('@/app/actions/settings/environments', () => environments);
vi.mock('@/app/actions/email-addresses', () => emails);
vi.mock('@/app/actions/api-keys', () => keys);
vi.mock('@/app/actions/dashboard/org-members', () => members);
vi.mock('@/app/actions/notification-preferences', () => preferences);
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('sonner', () => ({ toast }));

import { AddEmailAddressWizard } from './AddEmailAddressWizard';
import { ApiKeysSettings } from './ApiKeysSettings';
import { EmailAddressesSettings } from './EmailAddressesSettings';
import { EnvironmentsSettings } from './EnvironmentsSettings';
import { IntegrationKeysSection } from './IntegrationKeysSection';
import { OrganizationMembersSection } from './OrganizationMembersSection';
import { TimeZoneSetting } from './TimeZoneSetting';
import { WebhooksSettings } from './WebhooksSettings';

const MESSAGES = localeMessages('en');
const { noAnswer, noAnswerToChange } = MESSAGES.api.errors;
const ORG = { id: 'org-1', slug: 'acme', displayName: 'Acme' };
const SAVED_AT = '2026-12-21T10:00:00.000Z';
const lostConnection = () => new TypeError('Failed to fetch');

function savedWebhook(): WebhookSubscription {
    const sub = { id: 'wh-1', url: 'https://hooks.example.com', status: 'active', version: 2 };
    const chosen = { events: [], organizationIds: [], excludeOriginTags: [] };
    const saved = { ...sub, ...chosen, createdAt: SAVED_AT, updatedAt: SAVED_AT };
    return saved as unknown as WebhookSubscription;
}

function EnglishPage({ children }: { children: ReactNode }) {
    return (
        <NextIntlClientProvider locale="en" messages={MESSAGES} timeZone="UTC">
            {children}
        </NextIntlClientProvider>
    );
}

const open = (ui: ReactElement) => render(ui, { wrapper: EnglishPage });

function press(name: string) {
    fireEvent.click(screen.getByRole('button', { name }));
}

function type(field: HTMLElement, value: string) {
    fireEvent.change(field, { target: { value } });
}

const saidInToast = (text: string) => waitFor(() => expect(toast.error).toHaveBeenCalledWith(text));

describe('settings: a connection lost while a form is saved', () => {
    beforeEach(() => vi.resetAllMocks());
    afterEach(cleanup);

    it('keeps the webhook that was typed', async () => {
        webhooks.createWebhook.mockRejectedValue(lostConnection());
        open(<WebhooksSettings initialSubscriptions={[]} organizations={[ORG as never]} />);
        press('New webhook');
        type(screen.getByLabelText('Endpoint URL'), 'https://hooks.example.com/ever');
        press('Create');

        expect(await screen.findByText(noAnswerToChange)).toBeInTheDocument();
        expect(screen.getByLabelText('Endpoint URL')).toHaveValue('https://hooks.example.com/ever');
    });

    it('says next to the webhook that its test got no answer', async () => {
        webhooks.testWebhook.mockRejectedValue(lostConnection());
        open(<WebhooksSettings initialSubscriptions={[savedWebhook()]} organizations={[]} />);
        press('Test');

        expect(await screen.findByText(noAnswer)).toBeInTheDocument();
    });

    it('says that the deliveries of a webhook got no answer', async () => {
        webhooks.listWebhookDeliveries.mockRejectedValue(lostConnection());
        open(<WebhooksSettings initialSubscriptions={[savedWebhook()]} organizations={[]} />);
        press('Deliveries');

        expect(await screen.findByText(noAnswer)).toBeInTheDocument();
    });

    it('keeps the deliveries on the screen when reading them again got no answer', async () => {
        const delivery = { id: 'd-1', event: 'task.created', status: 'delivered', attempts: 1 };
        const deliveries = [{ ...delivery, createdAt: SAVED_AT }];
        webhooks.listWebhookDeliveries.mockResolvedValueOnce({ success: true, deliveries });
        webhooks.listWebhookDeliveries.mockRejectedValueOnce(lostConnection());
        webhooks.testWebhook.mockResolvedValue({ success: true, result: { ok: true } });
        webhooks.listWebhooks.mockResolvedValue({ success: true, subscriptions: [] });
        open(<WebhooksSettings initialSubscriptions={[savedWebhook()]} organizations={[]} />);
        press('Deliveries');
        await screen.findByText('task.created');
        press('Test');

        expect(await screen.findByText(noAnswer)).toBeInTheDocument();
        expect(screen.getByText('task.created')).toBeInTheDocument();
    });

    it('keeps the Environment that was typed', async () => {
        environments.createEnvironmentAction.mockRejectedValue(lostConnection());
        open(<EnvironmentsSettings initialEnvironments={[]} loadError={null} />);
        fireEvent.click(screen.getByTestId('environments-new'));
        type(screen.getByTestId('environment-name'), 'Python tools');
        fireEvent.click(screen.getByTestId('environment-save'));

        await saidInToast(noAnswerToChange);
        expect(screen.getByTestId('environment-name')).toHaveValue('Python tools');
    });

    it('makes no second Environment when only the publishing got no answer', async () => {
        const row = { id: 'env-1', slug: 'python-tools', name: 'Python tools', status: 'draft' };
        const data = { ...row, updatedAt: SAVED_AT } as unknown as Environment;
        const saved = { success: true, data };
        environments.createEnvironmentAction.mockResolvedValue(saved);
        environments.updateEnvironmentAction.mockResolvedValue(saved);
        environments.publishEnvironmentAction.mockRejectedValue(lostConnection());
        open(<EnvironmentsSettings initialEnvironments={[]} loadError={null} />);
        fireEvent.click(screen.getByTestId('environments-new'));
        type(screen.getByTestId('environment-name'), 'Python tools');
        fireEvent.click(screen.getByTestId('environment-save-publish'));
        await saidInToast(noAnswer);

        const publish = screen.getByTestId('environment-save-publish');
        await waitFor(() => expect(publish).toBeEnabled());
        fireEvent.click(publish);
        await waitFor(() =>
            expect(environments.updateEnvironmentAction).toHaveBeenCalledWith(
                'env-1',
                expect.objectContaining({ name: 'Python tools' }),
            ),
        );
        expect(environments.createEnvironmentAction).toHaveBeenCalledTimes(1);
    });

    it('leaves the next Environment alone when an earlier one was not published', async () => {
        const row = { id: 'env-1', slug: 'python-tools', name: 'Python tools', status: 'draft' };
        const data = { ...row, updatedAt: SAVED_AT } as unknown as Environment;
        let loseConnection = () => {};
        const publishing = new Promise((_resolve, reject) => {
            loseConnection = () => reject(lostConnection());
        });
        environments.createEnvironmentAction.mockResolvedValue({ success: true, data });
        environments.publishEnvironmentAction.mockReturnValue(publishing);
        open(<EnvironmentsSettings initialEnvironments={[]} loadError={null} />);
        fireEvent.click(screen.getByTestId('environments-new'));
        type(screen.getByTestId('environment-name'), 'Python tools');
        fireEvent.click(screen.getByTestId('environment-save-publish'));
        await waitFor(() => expect(environments.publishEnvironmentAction).toHaveBeenCalled());

        press('Cancel');
        fireEvent.click(screen.getByTestId('environments-new'));
        type(screen.getByTestId('environment-name'), 'Node tools');
        loseConnection();
        await saidInToast(noAnswer);
        const save = screen.getByTestId('environment-save');
        await waitFor(() => expect(save).toBeEnabled());
        fireEvent.click(save);

        await waitFor(() =>
            expect(environments.createEnvironmentAction).toHaveBeenLastCalledWith(
                expect.objectContaining({ name: 'Node tools' }),
            ),
        );
        expect(environments.updateEnvironmentAction).not.toHaveBeenCalled();
    });

    it('keeps the e-mail address that was typed in the wizard', async () => {
        emails.createEmailAddressAction.mockRejectedValue(lostConnection());
        open(
            <AddEmailAddressWizard
                open
                onClose={vi.fn()}
                onCreated={vi.fn()}
                apiOrigin="https://api.example.com"
            />,
        );
        press('Next');
        fireEvent.click(screen.getByLabelText('Resend'));
        press('Next');
        type(screen.getByLabelText('Email address'), 'team@example.com');
        press('Add address');

        expect(await screen.findByText(noAnswerToChange)).toBeInTheDocument();
        expect(screen.getByLabelText('Email address')).toHaveValue('team@example.com');
    });

    it('keeps the list of e-mail addresses when a confirmation got no answer', async () => {
        const row = { id: 'addr-1', address: 'team@example.com', direction: 'outbound' };
        emails.sendEmailAddressVerificationAction.mockRejectedValue(lostConnection());
        open(
            <EmailAddressesSettings
                initialAddresses={[{ ...row, pluginId: 'resend', verified: false } as never]}
                apiOrigin="https://api.example.com"
            />,
        );
        press('Send confirmation');

        await saidInToast(noAnswer);
        expect(screen.getByText('team@example.com')).toBeInTheDocument();
    });

    it('keeps the name of the API key that was typed', async () => {
        keys.createApiKey.mockRejectedValue(lostConnection());
        open(<ApiKeysSettings initialKeys={[]} />);
        press('Create API Key');
        type(screen.getByPlaceholderText('e.g. My Integration'), 'Backups');
        press('Create');

        await saidInToast(noAnswerToChange);
        expect(screen.getByPlaceholderText('e.g. My Integration')).toHaveValue('Backups');
    });

    it('keeps the integration key that was typed', async () => {
        keys.createIntegrationKey.mockRejectedValue(lostConnection());
        open(
            <IntegrationKeysSection
                initialKeys={[]}
                organizations={[ORG]}
                openOnArrival
                initialPreset="ever-gauzy"
            />,
        );
        type(screen.getByPlaceholderText('e.g. Ever Gauzy — Acme'), 'Time tracking');
        press('Create key');

        await saidInToast(noAnswerToChange);
        expect(screen.getByPlaceholderText('e.g. Ever Gauzy — Acme')).toHaveValue('Time tracking');
    });

    it('keeps the address of an invitation that got no answer', async () => {
        members.listOrgMembersAction.mockResolvedValue({ members: [], invitations: [] });
        members.inviteToOrganizationAction.mockRejectedValue(lostConnection());
        open(<OrganizationMembersSection organizationId="org-1" />);
        await screen.findByText('No members yet.');
        type(screen.getByTestId('org-invite-email'), 'marie@example.com');
        fireEvent.click(screen.getByTestId('org-invite-submit'));

        await saidInToast(noAnswerToChange);
        expect(screen.getByTestId('org-invite-email')).toHaveValue('marie@example.com');
    });

    it('offers to read the members again when the list got no answer', async () => {
        members.listOrgMembersAction.mockRejectedValueOnce(lostConnection());
        members.listOrgMembersAction.mockResolvedValueOnce({
            members: [{ id: 'm-1', userId: 'u-1', username: 'Marie', isOwner: true }],
            invitations: [],
        });
        open(<OrganizationMembersSection organizationId="org-1" />);

        expect(await screen.findByRole('alert')).toHaveTextContent(noAnswer);
        const again = screen.getByRole('button', { name: 'Try again' });
        await waitFor(() => expect(again).toBeEnabled());
        fireEvent.click(again);

        expect(await screen.findByText('Marie')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('keeps the time zone that was saved before', async () => {
        preferences.setProfileTimezone.mockRejectedValue(lostConnection());
        open(<TimeZoneSetting timezone="Asia/Tokyo" />);
        fireEvent.click(screen.getByRole('radio', { name: 'UTC' }));

        expect(await screen.findByRole('alert')).toHaveTextContent(noAnswer);
        expect(screen.getByRole('radio', { name: /^My local time/ })).toBeChecked();
        expect(screen.getByRole('radio', { name: 'UTC' })).toBeEnabled();
    });

    it('never shows the members of the organization that was left meanwhile', async () => {
        const roster = (username: string) => ({
            members: [{ id: username, userId: username, username, isOwner: true }],
            invitations: [],
        });
        let answerLate = () => {};
        const late = new Promise((resolve) => {
            answerLate = () => resolve(roster('Marie'));
        });
        members.listOrgMembersAction.mockRejectedValueOnce(lostConnection());
        members.listOrgMembersAction.mockReturnValueOnce(late);
        members.listOrgMembersAction.mockResolvedValueOnce(roster('Paul'));
        const { rerender } = open(<OrganizationMembersSection organizationId="org-1" />);
        const again = await screen.findByRole('button', { name: 'Try again' });
        await waitFor(() => expect(again).toBeEnabled());
        fireEvent.click(again);

        rerender(<OrganizationMembersSection organizationId="org-2" />);
        expect(await screen.findByText('Paul')).toBeInTheDocument();
        await act(async () => answerLate());

        expect(screen.getByText('Paul')).toBeInTheDocument();
        expect(screen.queryByText('Marie')).toBeNull();
    });
});
