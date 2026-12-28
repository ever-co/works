import { redactErrorText } from '../utils/error-text-redaction';
import type { BulkCaptureImagesResponseDto } from './work-generation.service';

/** An error of a provider can be a whole page of text. */
const MAX_ERROR_CHARS = 300;
const MAX_READ_ERROR_CHARS = 2000;
/** What follows the path of an address: an address of a screenshot provider has its key there. */
const ADDRESS_QUERY = /(https?:\/\/[^\s?#]+)[?#]\S*/gi;

function countOf(count: number, one: string, many: string): string {
    if (count === 1) {
        return `1 ${one}`;
    }
    return `${count} ${many}`;
}

function describeSaved(savedCount: number): string {
    if (savedCount === 0) {
        return 'No picture added';
    }
    return `${countOf(savedCount, 'picture', 'pictures')} added`;
}

/** "41 pictures added, 6 pages could not be captured": what a capture left on the items. */
export function describeCapturedPictures(report: BulkCaptureImagesResponseDto): string {
    if (report.totalProcessed === 0) {
        return report.message ?? 'No page to capture';
    }
    const savedCount = report.savedCount ?? 0;
    const parts = [describeSaved(savedCount)];

    const notSavedCount = report.results.filter((result) => isTakenButNotSaved(result)).length;
    if (notSavedCount > 0) {
        parts.push(`${countOf(notSavedCount, 'picture', 'pictures')} could not be saved`);
    }
    const failedCount = report.errorCount - notSavedCount;
    if (failedCount > 0) {
        parts.push(`${countOf(failedCount, 'page', 'pages')} could not be captured`);
    }
    const unchangedCount = report.totalProcessed - report.errorCount - savedCount;
    if (unchangedCount > 0) {
        parts.push(`${countOf(unchangedCount, 'item', 'items')} left as before`);
    }
    if (report.stoppedEarly) {
        parts.push('stopped early');
    }
    return parts.join(', ');
}

function isTakenButNotSaved(result: BulkCaptureImagesResponseDto['results'][number]): boolean {
    return Boolean(result.primaryImage) && Boolean(result.error);
}

/**
 * What went wrong for most of the items, `undefined` when nothing did. A spent budget or a key that
 * is missing fails every page the same way, and the counts alone do not say so.
 */
export function mainErrorOf(report: BulkCaptureImagesResponseDto): string | undefined {
    const countByError = new Map<string, number>();
    let mainError: string | undefined;
    let highestCount = 0;
    for (const { error } of report.results) {
        if (!error) {
            continue;
        }
        const count = (countByError.get(error) ?? 0) + 1;
        countByError.set(error, count);
        if (count > highestCount) {
            highestCount = count;
            mainError = error;
        }
    }
    if (mainError === undefined) {
        return undefined;
    }
    return withoutKeys(mainError).slice(0, MAX_ERROR_CHARS);
}

function withoutKeys(error: string): string {
    const withoutQueries = error.slice(0, MAX_READ_ERROR_CHARS).replace(ADDRESS_QUERY, '$1');
    return redactErrorText(withoutQueries);
}
