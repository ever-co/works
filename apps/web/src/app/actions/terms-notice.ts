'use server';

import type { TermsAcceptanceClaim } from '@/lib/api/auth';
import { termsAPI } from '@/lib/api/terms';

/** The notice is on the screen. When this is lost, the next page load that shows it reports it again. */
export async function markTermsNoticeSeen({
    documentId,
    version,
}: Pick<TermsAcceptanceClaim, 'documentId' | 'version'>): Promise<void> {
    try {
        await termsAPI.markSeen({ documentId, version });
    } catch (error) {
        console.error('Failed to record that the notice about new Terms was seen:', error);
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
        return { success: true };
    } catch (error) {
        console.error('Failed to record the acceptance of the new Terms:', error);
        return { success: false };
    }
}
