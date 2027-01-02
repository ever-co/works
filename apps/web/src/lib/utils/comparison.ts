import { getWorkCapabilities } from '@ever-works/contracts';
import type { Work } from '@/lib/api/work';
import { canEdit } from '@/lib/permissions';

export function buildPublicComparisonUrl(websiteUrl: string, comparisonSlug: string): string {
    // Security: reject non-HTTP(S) schemes (e.g. javascript:, data:) to prevent stored XSS
    // when a deployment plugin writes a malicious URL into work.website.
    if (!websiteUrl.startsWith('https://') && !websiteUrl.startsWith('http://')) {
        return '#';
    }
    return `${websiteUrl.replace(/\/+$/, '')}/comparisons/${encodeURIComponent(comparisonSlug)}`;
}

/** Shows the day in UTC: a comparison file edited by hand can hold the day alone. */
export function formatComparisonDate(value: string, locale: string): string {
    const day = value.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
    const date = new Date(day ?? '');
    if (Number.isNaN(date.getTime())) return value;
    const formatter = new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
    });
    return formatter.format(date);
}

type ScheduledComparisonsSubject = Pick<Work, 'comparisonsEnabled' | 'kind' | 'userRole'>;

/**
 * The saved value of a Work's "generate on a schedule" switch, or `null` when the switch is not
 * shown: no Work was loaded, the person may not edit it, or its kind has no comparisons.
 */
export function scheduledComparisonsSwitch(
    work: ScheduledComparisonsSubject | null | undefined,
): boolean | null {
    if (!work) {
        return null;
    }
    const kindHasComparisons = getWorkCapabilities(work.kind).comparisons;
    if (!kindHasComparisons || !canEdit(work.userRole)) {
        return null;
    }
    return work.comparisonsEnabled ?? false;
}
