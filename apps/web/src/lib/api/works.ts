import 'server-only';
import { clientIpHeaders } from './client-ip';
import { serverMutation } from './server-api';

/**
 * EW-617 G4 — server-side client for `POST /api/works/quick-create`.
 *
 * Wraps the wizard's "Generate now" button: takes the prompt + the user's
 * onboarding choices and asks the API to create a Work + start AI
 * generation in one round-trip. Returns the new work id + the generation
 * history id so the client can navigate + poll.
 */
export interface QuickCreateWorkRequest {
    readonly slug: string;
    readonly name: string;
    readonly description: string;
    readonly prompt: string;
    readonly organization?: boolean;
    readonly owner?: string;
    readonly gitProvider?: string;
    readonly deployProvider?: string;
    readonly storageProvider?: string;
    readonly websiteTemplateId?: string;
    /** Work-kind chip value (website, landing-page, blog, directory,
     *  awesome-repo, repo). Drives the kind-aware default website template;
     *  the API coerces unknown values to 'default'. */
    readonly kind?: string;
    readonly model?: string;
    /** EW-617 G7 — Cloudflare Turnstile token; verified server-side
     *  when `CAPTCHA_PROVIDER` is set on the API. */
    readonly captchaToken?: string;
    /** EW-617 G8 — funnel correlation UUID minted at wizard mount.
     *  Threaded into telemetry events. */
    readonly correlationId?: string;
    /** Signed note of the files attached on the home page. */
    readonly filesNote?: string;
}

export interface QuickCreateWorkResponse {
    readonly status: 'pending';
    readonly work: { readonly id: string; readonly slug: string; readonly name: string };
    readonly generation: { readonly historyId: string; readonly message: string };
    /** Only when the request had a `filesNote`; `left` names the files that were not added. */
    readonly files?: { readonly added: number; readonly left: readonly string[] };
}

export const worksAPI = {
    // The visitor's address is passed on, so the API's limit and captcha check are the visitor's.
    async quickCreate(body: QuickCreateWorkRequest) {
        return serverMutation<QuickCreateWorkResponse>({
            endpoint: '/works/quick-create',
            data: body,
            method: 'POST',
            wrapInData: false,
            headers: await clientIpHeaders(),
        });
    },
};
