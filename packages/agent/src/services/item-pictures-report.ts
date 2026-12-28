import type { BulkCaptureImagesResponseDto } from './work-generation.service';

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
