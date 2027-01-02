import type { TermsAcceptanceClaim } from '@/lib/api/auth';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

/** How long "Later" hides the notice in this browser. */
export const PUT_OFF_DAYS = 3;

/** One person and one version: nobody else, and no newer version, is covered by "Later". */
export function termsNoticeStorageKey(
    userId: string,
    { documentId, version }: Pick<TermsAcceptanceClaim, 'documentId' | 'version'>,
): string {
    return `ew-terms-notice:${userId}:${documentId}@${version}`;
}

/** Whether the notice is still put off. `stored` is the moment the person chose "Later". */
export function isPutOff(stored: string | null, now: Date): boolean {
    if (stored === null) return false;
    const elapsed = now.getTime() - Date.parse(stored);
    // A moment that cannot be read, or that lies ahead of this clock, hides nothing.
    return elapsed >= 0 && elapsed < PUT_OFF_DAYS * DAY_IN_MS;
}
