import type { ImportResult } from '@/lib/api/account-transfer.types';

export type ImportOutcome = 'success' | 'partial' | 'failed';

/**
 * How an import ended: `partial` when it went through but the content of a Work stayed in the
 * file, so the page never calls that a full success.
 */
export function importOutcome(
    result: Pick<ImportResult, 'success' | 'worksWithoutContent'>,
): ImportOutcome {
    if (!result.success) {
        return 'failed';
    }
    const worksWithoutContent = result.worksWithoutContent ?? [];
    if (worksWithoutContent.length > 0) {
        return 'partial';
    }
    return 'success';
}
