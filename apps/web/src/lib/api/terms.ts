import 'server-only';
import { headers } from 'next/headers';
import type { TermsAcceptanceClaim, TermsAcceptanceDocument } from './auth';
import { clientIpHeaders } from './client-ip';
import { serverFetch, serverMutation } from './server-api';
import { visitorBrowser } from './sign-in-browser';

/** New Terms the signed-in person has not accepted, from `GET /terms/pending`. */
export interface PendingTermsDocument extends TermsAcceptanceDocument {
    /** The page that says what changes. */
    changesUrl: string;
    /** ISO moment the notice was first on the person's screen; null until it was. */
    firstSeenAt: string | null;
    /** Calendar day `YYYY-MM-DD` from which the new Terms apply to this person. */
    appliesFrom: string;
}

/** The new Terms to tell a person about, or `null` when there is nothing to tell. */
export type PendingTermsNotice = PendingTermsDocument | null;

/** The address and the browser that go on file with an acceptance: the visitor's, not the web server's. */
async function visitorHeaders(): Promise<Record<string, string>> {
    const address = await clientIpHeaders();
    const browser = visitorBrowser(await headers());
    if (!browser) return address;
    return { ...address, 'User-Agent': browser };
}

export const termsAPI = {
    /**
     * The new Terms to tell the signed-in person about, or `null`: nothing is announced, they have
     * accepted it, or the answer could not be read. The notice is never a reason for the shell to fail.
     */
    pendingNotice: async (locale: string): Promise<PendingTermsNotice> => {
        try {
            const documents = await serverFetch<PendingTermsDocument[]>(
                `/terms/pending?locale=${encodeURIComponent(locale)}`,
            );
            return documents[0] ?? null;
        } catch {
            return null;
        }
    },

    /** Record that the notice was on the person's screen. Only the first time counts: the answer is what is on file. */
    markSeen: async (shown: Pick<TermsAcceptanceClaim, 'documentId' | 'version'>) => {
        return serverMutation<{ appliesFrom: string | null }>({
            endpoint: '/terms/seen',
            method: 'POST',
            data: shown,
            wrapInData: false,
        });
    },

    /** Record the person's acceptance of the document they were shown. */
    accept: async (shown: TermsAcceptanceClaim) => {
        return serverMutation<unknown>({
            endpoint: '/terms/accept',
            method: 'POST',
            data: { terms: [shown] },
            wrapInData: false,
            headers: await visitorHeaders(),
        });
    },
};
