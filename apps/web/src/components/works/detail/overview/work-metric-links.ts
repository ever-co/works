import type { WorkMetricValue } from '@ever-works/contracts';
import { ROUTES } from '@/lib/constants';
import type { WorkPermissions } from '@/lib/permissions';
import { withRecordTab } from '@/lib/record-visibility';

export interface WorkMetricLinkContext {
    readonly workId: string;
    /** The Organization whose Works are counted, for a company Work. */
    readonly organizationId: string | null;
    readonly permissions: Pick<WorkPermissions, 'canManageMembers' | 'canAccessSettings'>;
}

/** The list behind a number, or `null` when there is none or the person may not open it. */
function listHref(metric: WorkMetricValue, context: WorkMetricLinkContext): string | null {
    const { workId, organizationId, permissions } = context;
    if (metric.id === 'open-tasks') {
        return `${ROUTES.DASHBOARD_WORK(workId)}/tasks`;
    }
    if (metric.id === 'team-members' && permissions.canManageMembers) {
        return ROUTES.DASHBOARD_WORK_MEMBERS(workId);
    }
    if (metric.value === 0) return null;
    if (metric.id === 'agents') {
        // The Agents of teammates count too, so the list opens on the tab that shows them.
        return withRecordTab(`${ROUTES.DASHBOARD_AGENTS}?workId=${workId}`, 'organization');
    }
    if (metric.id === 'works-owned' && organizationId) {
        return `${ROUTES.DASHBOARD_WORKS}?organizationId=${organizationId}`;
    }
    return null;
}

/** Where a person can do something about a number that is missing. */
function remedyHref(metric: WorkMetricValue, context: WorkMetricLinkContext): string | null {
    if (metric.reason === 'keptBySite') {
        return ROUTES.DASHBOARD_WORK_ACTIVITY(context.workId);
    }
    const needsAnalytics = metric.state === 'not_configured' && !metric.reason;
    if (needsAnalytics && context.permissions.canAccessSettings) {
        return ROUTES.DASHBOARD_WORK_PLUGINS(context.workId);
    }
    return null;
}

export function workMetricHref(
    metric: WorkMetricValue,
    context: WorkMetricLinkContext,
): string | null {
    if (metric.state === 'ok') return listHref(metric, context);
    return remedyHref(metric, context);
}
