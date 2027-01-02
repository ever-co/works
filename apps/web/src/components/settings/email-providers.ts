import type { EmailAddressDirection } from '@/lib/api/email-addresses';

/*
 * EW-P4-3 — the email-provider choices the add-address wizard offers. A leaf
 * module (no React), so it is testable on its own.
 */

/** The wizard's notes under `notifications-v2.emails.wizard.inboundSecret`. */
export type InboundSecretNote = 'postmark' | 'mailgun' | 'everEmailRouter';

export interface EmailProviderOption {
    id: string;
    name: string;
    inbound: boolean;
    outbound: boolean;
    /** How the provider authenticates its inbound webhook (shown for inbound). */
    inboundSecret?: InboundSecretNote;
}

/**
 * The shipped email-provider plugins (docs/features/agent-email.md). Postmark,
 * Mailgun and the Ever Email Router can receive mail; the router only receives.
 */
export const EMAIL_PROVIDERS: readonly EmailProviderOption[] = [
    {
        id: 'postmark',
        name: 'Postmark',
        inbound: true,
        outbound: true,
        inboundSecret: 'postmark',
    },
    {
        id: 'mailgun',
        name: 'Mailgun',
        inbound: true,
        outbound: true,
        inboundSecret: 'mailgun',
    },
    {
        id: 'ever-email-router',
        name: 'Ever Email Router',
        inbound: true,
        outbound: false,
        inboundSecret: 'everEmailRouter',
    },
    { id: 'resend', name: 'Resend', inbound: false, outbound: true },
    { id: 'sendgrid', name: 'SendGrid', inbound: false, outbound: true },
    {
        id: 'mailchimp-transactional',
        name: 'Mailchimp Transactional (Mandrill)',
        inbound: false,
        outbound: true,
    },
];

export function providersFor(direction: EmailAddressDirection): EmailProviderOption[] {
    return EMAIL_PROVIDERS.filter((p) =>
        direction === 'outbound'
            ? p.outbound
            : direction === 'inbound'
              ? p.inbound
              : p.inbound && p.outbound,
    );
}

/** The wizard's note for an address that receives mail names exactly the providers it offers. */
export function receivingProviderNames(direction: EmailAddressDirection, locale: string): string {
    const names = providersFor(direction).map((p) => p.name);
    const list = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
    return list.format(names);
}
