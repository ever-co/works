'use server';

import { refresh } from 'next/cache';
import type { TermsAcceptanceClaim } from '@/lib/api/auth';
import { termsAPI } from '@/lib/api/terms';

/**
 * The notice is on the screen. Answers the day on file from which the new Terms apply, or `null` when this is lost:
 * the next page load that shows the notice reports it again.
 */
export async function markTermsNoticeSeen({
    documentId,
    version,
}: Pick<TermsAcceptanceClaim, 'documentId' | 'version'>): Promise<string | null> {
    try {
        const { appliesFrom } = await termsAPI.markSeen({ documentId, version });
        return appliesFrom;
    } catch (error) {
        console.error('Failed to record that the notice about new Terms was seen:', error);
        return null;
    }
}

/** Accept the new Terms exactly as they were announced. Never throws: the notice shows the failure. */
export async function acceptTerms({
    documentId,
    version,
    sha256,
    locale,
}: TermsAcceptanceClaim): Promise<{ success: boolean }> {
    try {
        await termsAPI.accept({ documentId, version, sha256, locale });
    } catch (error) {
        console.error('Failed to record the acceptance of the new Terms:', error);
        return { success: false };
    }
    // The dashboard layout stays in this visitor's router cache with the notice in it: going back
    // to it from a page outside the dashboard would show the accepted notice again.
    refresh();
    return { success: true };
}
