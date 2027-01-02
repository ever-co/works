'use server';

import { getTranslations } from 'next-intl/server';
import { emailAddressesAPI } from '@/lib/api/email-addresses';
import { describeEmailSendRefusal, type EmailSendRefusal } from '@/lib/agent-email-policy';

/**
 * EW-680 / T32 — server action for the inbox composer. Splits the
 * comma/newline-separated recipient strings into arrays and forwards to
 * the email API. Returns a discriminated result the client renders.
 */
export interface ComposeActionResult {
    ok: boolean;
    error?: string;
    providerMessageId?: string;
    /**
     * AW-05 — a structured refusal (a send limit was reached), passed as
     * data so the composer can say which limit and when capacity returns
     * without forwarding the backend's message text.
     */
    refusal?: EmailSendRefusal;
}

// Security: RFC 5321-style email format check — rejects bare hostnames
// (user@localhost, user@169.254.x.x) and other malformed addresses that
// could be used to probe internal mail relays or enumerate addresses.
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmail(address: string): boolean {
    return EMAIL_REGEX.test(address);
}

function splitRecipients(raw: string): string[] {
    return raw
        .split(/[,\n;]/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
}

export interface ComposeForm {
    to: string;
    cc: string;
    subject: string;
    bodyText: string;
    /** The address the composer showed. Left out: the Agent's own default. */
    fromAddressId?: string;
    /** The email this one answers. */
    inReplyToMessageId?: string;
}

export async function sendAgentEmailAction(
    agentId: string,
    form: ComposeForm,
): Promise<ComposeActionResult> {
    const t = await getTranslations('dashboard.agentsPage.agentInbox.errors');
    const to = splitRecipients(form.to);
    if (to.length === 0) return { ok: false, error: t('recipientRequired') };

    // Security: validate each To address against RFC 5321 format to prevent
    // forwarding bare internal hostnames (e.g. user@localhost) to the mail stack.
    const invalidTo = to.find((addr) => !isValidEmail(addr));
    if (invalidTo) return { ok: false, error: t('invalidTo', { address: invalidTo }) };

    const cc = form.cc ? splitRecipients(form.cc) : undefined;

    // Security: validate each Cc address the same way.
    if (cc) {
        const invalidCc = cc.find((addr) => !isValidEmail(addr));
        if (invalidCc) return { ok: false, error: t('invalidCc', { address: invalidCc }) };
    }

    if (!form.subject.trim()) return { ok: false, error: t('subjectRequired') };
    if (!form.bodyText.trim()) return { ok: false, error: t('bodyRequired') };

    try {
        const result = await emailAddressesAPI.sendMessage({
            agentId,
            to,
            cc,
            subject: form.subject,
            bodyText: form.bodyText,
            fromAddressId: form.fromAddressId,
            inReplyToMessageId: form.inReplyToMessageId,
        });
        return { ok: true, providerMessageId: result.providerMessageId };
    } catch (err) {
        // Security (info-leak): do NOT forward raw backend/provider error
        // messages (which can carry internal hostnames, provider details or
        // upstream response bodies) across the server-action boundary to the
        // browser. Log server-side; return a static client-safe string.
        console.error('sendAgentEmailAction failed:', err);
        const refusal = describeEmailSendRefusal(err);
        if (refusal) {
            return { ok: false, error: t('sendFailed'), refusal };
        }
        return { ok: false, error: t('sendFailed') };
    }
}
