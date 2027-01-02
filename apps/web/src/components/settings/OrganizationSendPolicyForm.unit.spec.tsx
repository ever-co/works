import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentInboxMode } from '@ever-works/contracts';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { EmailApprovalChoice } from '@/lib/agent-email-policy';
import type { OrganizationSendPolicyView } from '@/lib/organization-email-policy';

vi.mock('@/app/actions/settings/organization-agent-email', () => ({
    saveOrganizationSendPolicyAction: vi.fn(),
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));

import { OrganizationSendPolicyForm } from './OrganizationSendPolicyForm';

const messages = localeMessages('en');
const { autoSendConfirm, autoSendConfirmPlatform } = messages.organizations.settings.agentEmail;
const { keepGate, turnItOff } = messages.dashboard.agentsPage.email.policy;

const LABELS: Record<EmailApprovalChoice, RegExp> = {
    inherit: /^As set by the platform/,
    'draft-review': /^Draft for review/,
    'auto-send': /^Auto-send/,
};

function choice(mode: EmailApprovalChoice) {
    return screen.getByRole<HTMLInputElement>('radio', { name: LABELS[mode] });
}

function openForm(platformMode: AgentInboxMode, chosen: EmailApprovalChoice) {
    const view: OrganizationSendPolicyView = {
        organizationId: 'org-1',
        policy: chosen === 'inherit' ? null : { defaultMode: chosen },
        platform: { enforced: true, defaultMode: platformMode, configuredCaps: {} },
        canManage: true,
    };
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <OrganizationSendPolicyForm organizationSlug="acme" initialView={view} />
        </NextIntlClientProvider>,
    );
}

/** Sofia decides for her organization whether the mail of its Agents waits for a person. */
describe('the question before mail leaves without a person', () => {
    afterEach(cleanup);

    it.each<[AgentInboxMode, EmailApprovalChoice, EmailApprovalChoice, string]>([
        ['auto-send', 'draft-review', 'inherit', autoSendConfirmPlatform],
        ['auto-send', 'draft-review', 'auto-send', autoSendConfirm],
        // The platform's own Auto-send still holds mail to strangers. The organization's does not.
        ['auto-send', 'inherit', 'auto-send', autoSendConfirm],
        ['draft-review', 'draft-review', 'auto-send', autoSendConfirm],
        ['draft-review', 'inherit', 'auto-send', autoSendConfirm],
    ])('platform on %s: asks from %s to %s', (platformMode, from, to, question) => {
        openForm(platformMode, from);

        fireEvent.click(choice(to));
        expect(screen.getByRole('alertdialog')).toHaveTextContent(question);
        expect(choice(from).checked).toBe(true);

        fireEvent.click(screen.getByRole('button', { name: keepGate }));
        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect(choice(from).checked).toBe(true);

        fireEvent.click(choice(to));
        fireEvent.click(screen.getByRole('button', { name: turnItOff }));
        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect(choice(to).checked).toBe(true);
    });

    it.each<[AgentInboxMode, EmailApprovalChoice, EmailApprovalChoice]>([
        ['auto-send', 'inherit', 'draft-review'],
        ['auto-send', 'auto-send', 'draft-review'],
        ['auto-send', 'auto-send', 'inherit'],
        ['draft-review', 'inherit', 'draft-review'],
        ['draft-review', 'draft-review', 'inherit'],
        ['draft-review', 'auto-send', 'draft-review'],
        ['draft-review', 'auto-send', 'inherit'],
    ])('platform on %s: does not ask from %s to %s', (platformMode, from, to) => {
        openForm(platformMode, from);

        fireEvent.click(choice(to));
        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect(choice(to).checked).toBe(true);
    });
});
