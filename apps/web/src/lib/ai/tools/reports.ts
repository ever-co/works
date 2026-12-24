import 'server-only';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { tool } from 'ai';
import { hasLocale, type Locale } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { shownShareOfCap } from '@ever-works/contracts';
import { LOCALES } from '@/lib/constants';
import { callApi } from './generated/api-call';
import {
    toArray,
    labelize,
    money,
    groupCountChart,
    groupableFields,
    boardArtifact,
    countStat,
    inOrderOfTime,
    isInstant,
    isRecordId,
} from './reports-aggregate';
import {
    createReportTexts,
    type ReportLabel,
    type ReportSubject,
    type ReportTexts,
} from './report-texts';
import { REPORT_QUERIES, reportRows, type ReportField, type ReportPath } from './report-rows';
import type { CanvasArtifact } from '@/components/ai/canvas/types';

/**
 * Built-in report engine.
 *
 * A report fetches data from the platform API (as the logged-in user),
 * aggregates it, and returns a canvas artifact (chart / stat tiles / kanban).
 * The `run_report` tool exposes them to chat — e.g. "show me spend over time
 * for this work" or "how are my tasks distributed". This is the turnkey path
 * for the analytics use cases; the model can still hand-roll a report with a
 * read tool + `renderChart` when no built-in fits.
 */

type ReportResult = { artifact: CanvasArtifact } | { error: string };

interface ReportDef {
    id: string;
    /** English, for the model that picks the report. The card takes its words from `texts`. */
    title: string;
    description: string;
    needsWorkId?: boolean;
    run: (args: { workId?: string; texts: ReportTexts }) => Promise<ReportResult>;
}

/** The lists a report can read, with what each of them holds. */
const SUBJECTS = {
    '/api/tasks': 'tasks',
    '/api/agents': 'agents',
    '/api/me/missions': 'missions',
    '/api/me/work-proposals': 'ideas',
    '/api/works': 'works',
    '/api/skills': 'skills',
    '/api/skills/catalog': 'catalogSkills',
    '/api/notifications': 'notifications',
    '/api/notification-channels': 'channels',
    '/api/webhooks': 'webhooks',
    '/api/webhooks/deliveries': 'deliveries',
    '/api/plugins': 'plugins',
    '/api/organizations': 'organizations',
    '/api/templates': 'templates',
    '/api/conversations': 'conversations',
    '/api/activity-log': 'activity',
    '/api/auth/api-keys': 'apiKeys',
    '/api/email/addresses': 'emailAddresses',
    '/api/email/messages': 'emailMessages',
    '/api/works/{workId}/members': 'members',
    '/api/works/{id}/items': 'items',
    '/api/works/{id}/comparisons': 'comparisons',
    '/api/works/{id}/kb/documents': 'kbDocuments',
    '/api/works/{id}/kb/tags': 'kbTags',
    '/api/deploy/works/{id}/domains': 'domains',
    '/api/deploy/works/{id}/deployments': 'deployments',
} as const satisfies Record<ReportPath, ReportSubject>;

/** Figures of the API that have a name of their own on the cards. */
const FIGURE_LABELS: Record<string, ReportLabel> = {
    items: 'items',
    categories: 'categories',
    tags: 'tags',
    comparisons: 'comparisons',
    currentSpendCents: 'currentSpend',
    capCents: 'cap',
    percentUsed: 'percentUsed',
    currency: 'currency',
    periodStart: 'periodStart',
    periodEnd: 'periodEnd',
};

// ── helpers ──────────────────────────────────────────────────────
// Pure aggregation helpers live in ./reports-aggregate (unit-tested).
// fetchArray is the one helper that does I/O, so it stays here.

/** The account-wide spend answer, read field by field. */
type SpendAnswer = Record<string, unknown> & { currency?: string };

function figureLabel(texts: ReportTexts, key: string): string {
    if (Object.hasOwn(FIGURE_LABELS, key)) return texts.label(FIGURE_LABELS[key]);
    return labelize(key.replace(/cents/i, ''));
}

/**
 * The share of the account cap a tile writes: $99.60 of $100 reads 99, never the whole cap below
 * it. An answer without both amounts keeps its own share, rounded.
 */
function accountCapShare(account: SpendAnswer, percentUsed: number): number {
    const spent = account.currentSpendCents;
    const cap = account.capCents;
    const hasSpend = typeof spent === 'number';
    const hasCap = typeof cap === 'number' && cap > 0;
    if (!hasSpend || !hasCap) {
        return Math.round(percentUsed);
    }
    return shownShareOfCap(spent, cap);
}

/** What a tile of the spend card shows, or null for a field that is no figure, such as `userId`. */
function spendFigure(
    texts: ReportTexts,
    key: string,
    value: unknown,
    account: SpendAnswer,
): string | number | null {
    if (typeof value === 'number') {
        if (/cents/i.test(key)) return texts.amount(value, account.currency);
        if (key === 'percentUsed') return accountCapShare(account, value);
        return value;
    }
    const isShortText = typeof value === 'string' && value.length < 40;
    if (!isShortText || key.endsWith('Id')) return null;
    if (!isInstant(value)) return value;
    if (key === 'periodEnd') return texts.lastDayBefore(value);
    return texts.day(value);
}

async function fetchArray(
    texts: ReportTexts,
    path: ReportPath,
    workId?: string,
): Promise<Record<string, unknown>[] | { error: string }> {
    const res = await callApi({
        method: 'GET',
        path,
        pathParams: workId ? { workId } : undefined,
        query: REPORT_QUERIES[path],
    });
    if (!res.success) return { error: res.error ?? texts.problem('failed') };
    return reportRows(path, res.data);
}

// ── report definitions ───────────────────────────────────────────

const REPORTS: ReportDef[] = [
    {
        id: 'tasks_by_status',
        title: 'Tasks by status',
        description: 'Bar chart of your tasks grouped by status.',
        run: async ({ texts }) => {
            const rows = await fetchArray(texts, '/api/tasks');
            if ('error' in rows) return rows;
            return { artifact: groupCountChart(texts, 'tasks', rows, 'status', 'bar') };
        },
    },
    {
        id: 'tasks_by_priority',
        title: 'Tasks by priority',
        description: 'Pie chart of your tasks grouped by priority.',
        run: async ({ texts }) => {
            const rows = await fetchArray(texts, '/api/tasks');
            if ('error' in rows) return rows;
            return { artifact: groupCountChart(texts, 'tasks', rows, 'priority', 'pie') };
        },
    },
    {
        id: 'tasks_board',
        title: 'Tasks kanban board',
        description: 'Kanban board of your tasks grouped into status columns.',
        run: async ({ texts }) => {
            const rows = await fetchArray(texts, '/api/tasks');
            if ('error' in rows) return rows;
            return { artifact: boardArtifact(texts, 'tasks', rows, 'status') };
        },
    },
    {
        id: 'agents_by_status',
        title: 'Agents by status',
        description: 'Bar chart of your agents grouped by status.',
        run: async ({ texts }) => {
            const rows = await fetchArray(texts, '/api/agents');
            if ('error' in rows) return rows;
            return { artifact: groupCountChart(texts, 'agents', rows, 'status', 'bar') };
        },
    },
    {
        id: 'missions_by_status',
        title: 'Missions by status',
        description: 'Bar chart of your missions grouped by status.',
        run: async ({ texts }) => {
            const rows = await fetchArray(texts, '/api/me/missions');
            if ('error' in rows) return rows;
            return { artifact: groupCountChart(texts, 'missions', rows, 'status', 'bar') };
        },
    },
    {
        id: 'work_spend_trend',
        title: 'Work spend over time',
        description: 'Daily spend trend for a work (area chart). Needs a workId.',
        needsWorkId: true,
        run: async ({ workId, texts }) => {
            const res = await callApi({
                method: 'GET',
                path: '/api/works/{workId}/usage/trend',
                pathParams: { workId: workId! },
                query: { granularity: 'day' },
            });
            if (!res.success) return { error: res.error ?? texts.problem('failed') };
            const buckets = ((res.data as { buckets?: Array<{ day: string; costCents: number }> })
                ?.buckets ?? []) as Array<{ day: string; costCents: number }>;
            return {
                artifact: {
                    id: randomUUID(),
                    kind: 'chart',
                    title: texts.title('spend', 'overTime'),
                    chartType: 'area',
                    xKey: 'day',
                    series: [{ key: 'spend', label: texts.label('spend') }],
                    data: buckets.map((b) => ({ day: b.day, spend: money(b.costCents) })),
                },
            };
        },
    },
    {
        id: 'work_spend_by_plugin',
        title: 'Work spend by plugin',
        description: 'Bar chart of a work’s spend per plugin. Needs a workId.',
        needsWorkId: true,
        run: async ({ workId, texts }) => {
            const res = await callApi({
                method: 'GET',
                path: '/api/works/{workId}/usage/summary',
                pathParams: { workId: workId! },
            });
            if (!res.success) return { error: res.error ?? texts.problem('failed') };
            const perPlugin = ((
                res.data as { perPlugin?: Array<{ pluginId: string; costCents: number }> }
            )?.perPlugin ?? []) as Array<{ pluginId: string; costCents: number }>;
            return {
                artifact: {
                    id: randomUUID(),
                    kind: 'chart',
                    title: texts.titleBy('spend', 'plugin'),
                    chartType: 'bar',
                    xKey: 'plugin',
                    series: [{ key: 'spend', label: texts.label('spend') }],
                    data: perPlugin.map((p) => ({ plugin: p.pluginId, spend: money(p.costCents) })),
                },
            };
        },
    },
    {
        id: 'work_usage_overview',
        title: 'Work usage overview',
        description: 'Stat tiles summarising a work’s current-period spend. Needs a workId.',
        needsWorkId: true,
        run: async ({ workId, texts }) => {
            const res = await callApi({
                method: 'GET',
                path: '/api/works/{workId}/usage/summary',
                pathParams: { workId: workId! },
            });
            if (!res.success) return { error: res.error ?? texts.problem('failed') };
            const s = res.data as {
                totalSpendCents?: number;
                currency?: string;
                periodStart?: string;
                perPlugin?: unknown[];
                globalBudget?: { percentUsed?: number } | null;
            };
            const stats: Array<{ label: string; value: string | number; hint?: string }> = [
                {
                    label: texts.label('totalSpend'),
                    value: texts.amount(s.totalSpendCents, s.currency),
                },
                { label: texts.label('period'), value: texts.month(s.periodStart) },
                {
                    label: texts.label('pluginsBilled'),
                    value: Array.isArray(s.perPlugin) ? s.perPlugin.length : 0,
                },
            ];
            if (s.globalBudget && typeof s.globalBudget.percentUsed === 'number') {
                stats.push({
                    label: texts.label('budgetUsed'),
                    value: texts.percent(s.globalBudget.percentUsed),
                });
            }
            return {
                artifact: { id: randomUUID(), kind: 'stat', title: texts.usageOverview, stats },
            };
        },
    },
    {
        id: 'account_spend_overview',
        title: 'Account spend overview',
        description: 'Stat tiles summarising your total spend and cap across all works.',
        run: async ({ texts }) => {
            const res = await callApi({ method: 'GET', path: '/api/me/usage/account-wide' });
            if (!res.success) return { error: res.error ?? texts.problem('failed') };
            const obj = (res.data ?? {}) as SpendAnswer;
            const stats: Array<{ label: string; value: string | number; hint?: string }> = [];
            for (const [key, value] of Object.entries(obj)) {
                const figure = spendFigure(texts, key, value, obj);
                if (figure !== null) stats.push({ label: figureLabel(texts, key), value: figure });
            }
            if (!stats.length) return { error: texts.problem('noData') };
            return {
                artifact: {
                    id: randomUUID(),
                    kind: 'stat',
                    title: texts.accountSpend,
                    stats: stats.slice(0, 6),
                },
            };
        },
    },

    // ── Wave 6: more catalogue reports ───────────────────────────
    {
        id: 'works_by_status',
        title: 'Works by status',
        description: 'Bar chart of your works grouped by status.',
        run: async ({ texts }) => {
            const rows = await fetchArray(texts, '/api/works');
            if ('error' in rows) return rows;
            return { artifact: groupCountChart(texts, 'works', rows, 'status', 'bar') };
        },
    },
    {
        id: 'ideas_by_status',
        title: 'Ideas by status',
        description: 'Bar chart of your ideas (work proposals) grouped by status.',
        run: async ({ texts }) => {
            const rows = await fetchArray(texts, '/api/me/work-proposals');
            if ('error' in rows) return rows;
            return { artifact: groupCountChart(texts, 'ideas', rows, 'status', 'bar') };
        },
    },
    {
        id: 'agents_board',
        title: 'Agents kanban board',
        description: 'Kanban board of your agents grouped into status columns.',
        run: async ({ texts }) => {
            const rows = await fetchArray(texts, '/api/agents');
            if ('error' in rows) return rows;
            return { artifact: boardArtifact(texts, 'agents', rows, 'status') };
        },
    },
    {
        id: 'missions_board',
        title: 'Missions kanban board',
        description: 'Kanban board of your missions grouped into status columns.',
        run: async ({ texts }) => {
            const rows = await fetchArray(texts, '/api/me/missions');
            if ('error' in rows) return rows;
            return { artifact: boardArtifact(texts, 'missions', rows, 'status') };
        },
    },
    {
        id: 'notifications_by_type',
        title: 'Notifications by type',
        description: 'Bar chart of your notifications grouped by type.',
        run: async ({ texts }) => {
            const rows = await fetchArray(texts, '/api/notifications');
            if ('error' in rows) return rows;
            return { artifact: groupCountChart(texts, 'notifications', rows, 'type', 'bar') };
        },
    },
    {
        id: 'webhook_deliveries_by_status',
        title: 'Webhook deliveries by status',
        description: 'Bar chart of recent webhook deliveries grouped by status.',
        run: async ({ texts }) => {
            const rows = await fetchArray(texts, '/api/webhooks/deliveries');
            if ('error' in rows) return rows;
            return {
                artifact: groupCountChart(texts, 'deliveries', rows, 'status', 'bar'),
            };
        },
    },
    {
        id: 'skills_count',
        title: 'Skills total',
        description: 'How many skills you have.',
        run: async ({ texts }) => {
            const rows = await fetchArray(texts, '/api/skills');
            if ('error' in rows) return rows;
            return { artifact: countStat(texts, 'skills', rows) };
        },
    },
    {
        id: 'api_keys_count',
        title: 'API keys total',
        description: 'How many API keys you have.',
        run: async ({ texts }) => {
            const rows = await fetchArray(texts, '/api/auth/api-keys');
            if ('error' in rows) return rows;
            return { artifact: countStat(texts, 'apiKeys', rows) };
        },
    },
    {
        id: 'work_members_by_role',
        title: 'Work members by role',
        description: 'Bar chart of a work’s members grouped by role. Needs a workId.',
        needsWorkId: true,
        run: async ({ workId, texts }) => {
            const rows = await fetchArray(texts, '/api/works/{workId}/members', workId);
            if ('error' in rows) return rows;
            return { artifact: groupCountChart(texts, 'members', rows, 'role', 'bar') };
        },
    },
    {
        id: 'work_items_per_day',
        title: 'Items generated per day',
        description:
            'Line chart of new items generated per day for a work, from its generation history. Needs a workId.',
        needsWorkId: true,
        run: async ({ workId, texts }) => {
            const res = await callApi({
                method: 'GET',
                path: '/api/works/{id}/history',
                pathParams: { id: workId! },
            });
            if (!res.success) return { error: res.error ?? texts.problem('failed') };
            const history = toArray(res.data) as Array<{
                createdAt?: string;
                newItemsCount?: number;
            }>;
            const perDay = new Map<string, number>();
            for (const entry of history) {
                const day = String(entry.createdAt ?? '').slice(0, 10);
                if (!day) continue;
                perDay.set(day, (perDay.get(day) ?? 0) + (Number(entry.newItemsCount) || 0));
            }
            const data = [...perDay.entries()]
                .sort((a, b) => a[0].localeCompare(b[0]))
                .map(([day, items]) => ({ day, items }));
            if (!data.length) return { error: texts.problem('noData') };
            return {
                artifact: {
                    id: randomUUID(),
                    kind: 'chart',
                    title: texts.title('items', 'generatedPerDay'),
                    chartType: 'line',
                    xKey: 'day',
                    series: [{ key: 'items', label: texts.label('newItems') }],
                    data,
                    description: texts.runs(history.length),
                },
            };
        },
    },
    {
        id: 'activity_per_day',
        title: 'Activity per day',
        description: 'Line chart of how many activity-log events occurred per day (recent).',
        run: async ({ texts }) => {
            const rows = await fetchArray(texts, '/api/activity-log');
            if ('error' in rows) return rows;
            const perDay = new Map<string, number>();
            for (const row of rows) {
                const day = String(row.createdAt ?? row.created_at ?? row.timestamp ?? '').slice(
                    0,
                    10,
                );
                if (!day) continue;
                perDay.set(day, (perDay.get(day) ?? 0) + 1);
            }
            const data = [...perDay.entries()]
                .sort((a, b) => a[0].localeCompare(b[0]))
                .map(([day, count]) => ({ day, count }));
            if (!data.length) return { error: texts.problem('noData') };
            return {
                artifact: {
                    id: randomUUID(),
                    kind: 'chart',
                    title: texts.title('activity', 'perDay'),
                    chartType: 'line',
                    xKey: 'day',
                    series: [{ key: 'count', label: texts.label('events') }],
                    data,
                },
            };
        },
    },
    {
        id: 'work_overview',
        title: 'Work item overview',
        description: 'Stat tiles summarising a work’s item counts by status. Needs a workId.',
        needsWorkId: true,
        run: async ({ workId, texts }) => {
            const res = await callApi({
                method: 'GET',
                path: '/api/works/{id}/count',
                pathParams: { id: workId! },
            });
            if (!res.success) return { error: res.error ?? texts.problem('failed') };
            const obj = (res.data ?? {}) as Record<string, unknown>;
            const stats: Array<{ label: string; value: string | number }> = [];
            for (const [key, value] of Object.entries(obj)) {
                if (typeof value === 'number')
                    stats.push({ label: figureLabel(texts, key), value });
            }
            if (!stats.length) return { error: texts.problem('noData') };
            return {
                artifact: {
                    id: randomUUID(),
                    kind: 'stat',
                    title: texts.title('items', 'total'),
                    stats: stats.slice(0, 6),
                },
            };
        },
    },
];

// ── factory-built catalogue reports ──────────────────────────────
// Compact factories for the common shapes (group-by chart, count stat) so the
// long tail of the report catalogue is data, not boilerplate.

type ReportScope = 'id' | 'workId';

function groupReport<P extends ReportPath>(
    id: string,
    title: string,
    description: string,
    path: P,
    field: ReportField<P>,
    viz: 'bar' | 'pie',
    scope?: ReportScope,
): ReportDef {
    return {
        id,
        title,
        description,
        needsWorkId: !!scope,
        run: async ({ workId, texts }) => {
            const res = await callApi({
                method: 'GET',
                path,
                pathParams: scope ? { [scope]: workId! } : undefined,
                query: REPORT_QUERIES[path],
            });
            if (!res.success) return { error: res.error ?? texts.problem('failed') };
            return {
                artifact: groupCountChart(
                    texts,
                    SUBJECTS[path],
                    reportRows(path, res.data),
                    field,
                    viz,
                ),
            };
        },
    };
}

function countReport(
    id: string,
    title: string,
    description: string,
    path: ReportPath,
    scope?: ReportScope,
): ReportDef {
    return {
        id,
        title,
        description,
        needsWorkId: !!scope,
        run: async ({ workId, texts }) => {
            const res = await callApi({
                method: 'GET',
                path,
                pathParams: scope ? { [scope]: workId! } : undefined,
                query: REPORT_QUERIES[path],
            });
            if (!res.success) return { error: res.error ?? texts.problem('failed') };
            return { artifact: countStat(texts, SUBJECTS[path], toArray(res.data)) };
        },
    };
}

/** Per-day count trend (line chart) of the rows a list endpoint created. */
function timeseriesReport<P extends ReportPath>(
    id: string,
    title: string,
    description: string,
    path: P,
    timeField: ReportField<P>,
    how: 'perDay' | 'createdPerDay',
    scope?: ReportScope,
): ReportDef {
    return {
        id,
        title,
        description,
        needsWorkId: !!scope,
        run: async ({ workId, texts }) => {
            const res = await callApi({
                method: 'GET',
                path,
                pathParams: scope ? { [scope]: workId! } : undefined,
                query: REPORT_QUERIES[path],
            });
            if (!res.success) return { error: res.error ?? texts.problem('failed') };
            const perDay = new Map<string, number>();
            for (const row of toArray(res.data)) {
                const day = String(row[timeField] ?? '').slice(0, 10);
                if (!day) continue;
                perDay.set(day, (perDay.get(day) ?? 0) + 1);
            }
            const data = [...perDay.entries()]
                .sort((a, b) => a[0].localeCompare(b[0]))
                .map(([day, count]) => ({ day, count }));
            if (!data.length) return { error: texts.problem('noData') };
            return {
                artifact: {
                    id: randomUUID(),
                    kind: 'chart',
                    title: texts.title(SUBJECTS[path], how),
                    chartType: 'line',
                    xKey: 'day',
                    series: [{ key: 'count', label: texts.label('count') }],
                    data,
                },
            };
        },
    };
}

REPORTS.push(
    // group-by distributions
    groupReport(
        'notifications_read_state',
        'Notifications: read vs unread',
        'Breakdown of your notifications by read state.',
        '/api/notifications',
        'isRead',
        'pie',
    ),
    groupReport(
        'notification_channels_by_type',
        'Notification channels by type',
        'Your notification channels grouped by the plugin that delivers them.',
        '/api/notification-channels',
        'pluginId',
        'pie',
    ),
    groupReport(
        'notifications_by_event',
        'Notifications by event type',
        'Your notifications grouped by event type.',
        '/api/notifications',
        'type',
        'bar',
    ),
    groupReport(
        'plugins_by_enabled',
        'Plugins by enabled state',
        'Available plugins grouped by whether they are enabled.',
        '/api/plugins',
        'enabled',
        'bar',
    ),
    groupReport(
        'plugins_by_category',
        'Plugins by category',
        'Available plugins grouped by category.',
        '/api/plugins',
        'category',
        'bar',
    ),
    groupReport(
        'organizations_by_status',
        'Organizations by status',
        'Your organizations grouped by registration status.',
        '/api/organizations',
        'registrationStatus',
        'bar',
    ),
    groupReport(
        'email_addresses_by_type',
        'Email addresses by type',
        'Your configured email addresses grouped by direction (sending, receiving or both).',
        '/api/email/addresses',
        'direction',
        'pie',
    ),
    groupReport(
        'email_addresses_by_status',
        'Email addresses by status',
        'Your email addresses grouped by verification status.',
        '/api/email/addresses',
        'verified',
        'bar',
    ),
    groupReport(
        'activity_by_status',
        'Activity by status',
        'Recent activity-log entries grouped by status.',
        '/api/activity-log',
        'status',
        'pie',
    ),
    groupReport(
        'activity_by_type',
        'Activity by type',
        'Recent activity-log entries grouped by type.',
        '/api/activity-log',
        'actionType',
        'bar',
    ),
    groupReport(
        'skills_by_scope',
        'Skills by scope',
        'Your installed skills grouped by owner scope.',
        '/api/skills',
        'ownerType',
        'pie',
    ),
    groupReport(
        'templates_by_type',
        'Templates by type',
        'Website templates grouped by source (built-in or custom).',
        '/api/templates',
        'sourceType',
        'bar',
    ),
    groupReport(
        'kb_documents_by_class',
        'KB documents by class',
        'A work’s KB documents grouped by class. Needs a workId.',
        '/api/works/{id}/kb/documents',
        'class',
        'pie',
        'id',
    ),
    groupReport(
        'work_domains_by_verified',
        'Custom domains by verification',
        'A work’s custom domains grouped by verification state. Needs a workId.',
        '/api/deploy/works/{id}/domains',
        'verified',
        'bar',
        'id',
    ),
    groupReport(
        'work_items_by_category',
        'Items by category',
        'A work’s items grouped by category. Needs a workId.',
        '/api/works/{id}/items',
        'category',
        'bar',
        'id',
    ),
    groupReport(
        'comparisons_by_category',
        'Comparisons by category',
        'A work’s comparisons grouped by category. Needs a workId.',
        '/api/works/{id}/comparisons',
        'category',
        'pie',
        'id',
    ),
    groupReport(
        'deployments_by_state',
        'Deployments by state',
        'A work’s deployments grouped by state. Needs a workId.',
        '/api/deploy/works/{id}/deployments',
        'state',
        'bar',
        'id',
    ),
    // count stats
    countReport('tasks_count', 'Tasks total', 'How many tasks you have.', '/api/tasks'),
    countReport('agents_count', 'Agents total', 'How many agents you have.', '/api/agents'),
    countReport(
        'missions_count',
        'Missions total',
        'How many missions you have.',
        '/api/me/missions',
    ),
    countReport(
        'ideas_count',
        'Ideas total',
        'How many ideas (work proposals) you have.',
        '/api/me/work-proposals',
    ),
    countReport('webhooks_count', 'Webhooks total', 'How many webhooks you have.', '/api/webhooks'),
    countReport(
        'organizations_count',
        'Organizations total',
        'How many organizations you have.',
        '/api/organizations',
    ),
    countReport(
        'notification_channels_count',
        'Notification channels total',
        'How many notification channels you have.',
        '/api/notification-channels',
    ),
    countReport(
        'templates_count',
        'Templates total',
        'How many website templates are available.',
        '/api/templates',
    ),
    countReport(
        'comparisons_count',
        'Comparisons total',
        'How many comparisons a work has. Needs a workId.',
        '/api/works/{id}/comparisons',
        'id',
    ),
    countReport(
        'deployments_count',
        'Deployments total',
        'How many deployments a work has. Needs a workId.',
        '/api/deploy/works/{id}/deployments',
        'id',
    ),
    countReport(
        'kb_documents_count',
        'KB documents total',
        'How many KB documents a work has. Needs a workId.',
        '/api/works/{id}/kb/documents',
        'id',
    ),
    countReport(
        'kb_tags_count',
        'KB tags total',
        'How many KB tags a work has. Needs a workId.',
        '/api/works/{id}/kb/tags',
        'id',
    ),
    countReport(
        'work_members_count',
        'Members total',
        'How many members a work has. Needs a workId.',
        '/api/works/{workId}/members',
        'workId',
    ),
);

REPORTS.push(
    // more group-by distributions
    groupReport(
        'works_by_domain_type',
        'Works by domain type',
        'Your works grouped by domain type.',
        '/api/works',
        'domainType',
        'bar',
    ),
    groupReport(
        'works_by_deploy_provider',
        'Works by deploy provider',
        'Your works grouped by deploy provider.',
        '/api/works',
        'deployProvider',
        'bar',
    ),
    groupReport(
        'agents_by_scope',
        'Agents by scope',
        'Your agents grouped by scope.',
        '/api/agents',
        'scope',
        'pie',
    ),
    groupReport(
        'agents_by_provider',
        'Agents by AI provider',
        'Your agents grouped by AI provider.',
        '/api/agents',
        'aiProviderId',
        'bar',
    ),
    groupReport(
        'skills_catalog_by_tag',
        'Skill catalog by tag',
        'Catalog skills grouped by tag. A skill with several tags counts once for each.',
        '/api/skills/catalog',
        'tags',
        'bar',
    ),
    groupReport(
        'notifications_by_category',
        'Notifications by category',
        'Your notifications grouped by category.',
        '/api/notifications',
        'category',
        'bar',
    ),
    groupReport(
        'email_messages_by_direction',
        'Email messages by direction',
        'Your email messages grouped by direction.',
        '/api/email/messages',
        'direction',
        'pie',
    ),
    groupReport(
        'kb_documents_by_status',
        'KB documents by status',
        'A work’s KB documents grouped by status. Needs a workId.',
        '/api/works/{id}/kb/documents',
        'status',
        'bar',
        'id',
    ),
    // more count stats
    countReport(
        'conversations_count',
        'Conversations total',
        'How many chat conversations you have.',
        '/api/conversations',
    ),
    countReport(
        'email_addresses_count',
        'Email addresses total',
        'How many email addresses you have configured.',
        '/api/email/addresses',
    ),
    countReport(
        'email_messages_count',
        'Email messages total',
        'How many email messages you have.',
        '/api/email/messages',
    ),
    countReport(
        'skill_catalog_count',
        'Skill catalog size',
        'How many skills are in the catalog.',
        '/api/skills/catalog',
    ),
    countReport(
        'work_items_count',
        'Work items total',
        'How many items a work has. Needs a workId.',
        '/api/works/{id}/items',
        'id',
    ),
    // per-day trends
    timeseriesReport(
        'notifications_per_day',
        'Notifications per day',
        'How many notifications arrived per day.',
        '/api/notifications',
        'createdAt',
        'perDay',
    ),
    timeseriesReport(
        'organizations_per_day',
        'Organizations created per day',
        'New organizations created per day.',
        '/api/organizations',
        'createdAt',
        'createdPerDay',
    ),
    timeseriesReport(
        'tasks_per_day',
        'Tasks created per day',
        'New tasks created per day.',
        '/api/tasks',
        'createdAt',
        'createdPerDay',
    ),
    timeseriesReport(
        'agents_per_day',
        'Agents created per day',
        'New agents created per day.',
        '/api/agents',
        'createdAt',
        'createdPerDay',
    ),
    timeseriesReport(
        'missions_per_day',
        'Missions created per day',
        'New missions created per day.',
        '/api/me/missions',
        'createdAt',
        'createdPerDay',
    ),
    timeseriesReport(
        'ideas_per_day',
        'Ideas created per day',
        'New ideas (proposals) created per day.',
        '/api/me/work-proposals',
        'generatedAt',
        'createdPerDay',
    ),
    timeseriesReport(
        'email_messages_per_day',
        'Email messages per day',
        'Email message volume per day.',
        '/api/email/messages',
        'createdAt',
        'perDay',
    ),
    timeseriesReport(
        'webhook_deliveries_per_day',
        'Webhook deliveries per day',
        'Webhook delivery volume per day.',
        '/api/webhooks/deliveries',
        'createdAt',
        'perDay',
    ),
    timeseriesReport(
        'kb_documents_per_day',
        'KB documents created per day',
        'New KB documents per day for a work. Needs a workId.',
        '/api/works/{id}/kb/documents',
        'createdAt',
        'createdPerDay',
        'id',
    ),
    timeseriesReport(
        'comparisons_per_day',
        'Comparisons created per day',
        'New comparisons per day for a work. Needs a workId.',
        '/api/works/{id}/comparisons',
        'generated_at',
        'createdPerDay',
        'id',
    ),
);

REPORTS.push(
    groupReport(
        'skills_by_status',
        'Skills by status',
        'Your skills grouped by status (ready, switched off, needs setup and so on).',
        '/api/skills',
        'cardState',
        'pie',
    ),
    groupReport(
        'works_by_template',
        'Works by website template',
        'Your works grouped by selected website template.',
        '/api/works',
        'websiteTemplateId',
        'bar',
    ),
    groupReport(
        'tasks_by_scope',
        'Tasks by scope',
        'Your tasks grouped by scope.',
        '/api/tasks',
        'scope',
        'bar',
    ),
    groupReport(
        'webhooks_by_status',
        'Webhooks by status',
        'Your webhooks grouped by status (active, paused, failed or disabled).',
        '/api/webhooks',
        'status',
        'pie',
    ),
    groupReport(
        'channels_by_enabled',
        'Notification channels by enabled state',
        'Your channels grouped by enabled state.',
        '/api/notification-channels',
        'enabled',
        'pie',
    ),
    groupReport(
        'email_messages_by_status',
        'Email messages by status',
        'Your email messages grouped by status.',
        '/api/email/messages',
        'status',
        'pie',
    ),
    groupReport(
        'agents_by_model',
        'Agents by model',
        'Your agents grouped by model.',
        '/api/agents',
        'modelId',
        'bar',
    ),
    countReport(
        'plugins_count',
        'Plugins total',
        'How many plugins are available.',
        '/api/plugins',
    ),
    countReport(
        'activity_count',
        'Activity entries total',
        'How many recent activity-log entries there are.',
        '/api/activity-log',
    ),
    timeseriesReport(
        'deployments_per_day',
        'Deployments per day',
        'Deployment volume per day for a work. Needs a workId.',
        '/api/deploy/works/{id}/deployments',
        'createdAt',
        'perDay',
        'id',
    ),
);

export const REPORT_IDS = REPORTS.map((r) => r.id);

/** `error` is shown in the chat. `hint` tells the model what to do and is not shown. */
function needsWork(texts: ReportTexts) {
    return {
        success: false,
        error: texts.problem('needsWork'),
        hint: 'This report needs a workId. Ask the user which Work it should cover.',
    };
}

type LoadTexts = () => Promise<ReportTexts>;

const createRunReport = (loadTexts: LoadTexts) =>
    tool({
        description:
            'Run a built-in report: fetches data as the logged-in user, aggregates it, and renders a ' +
            'chart / stat tiles / kanban in the canvas. Pass `workId` for work-scoped reports. ' +
            'After calling, give a one-line summary. Available reports — ' +
            REPORTS.map((r) => `${r.id}: ${r.title}${r.needsWorkId ? ' (needs workId)' : ''}`).join(
                '; ',
            ) +
            '.',
        inputSchema: z.object({
            reportId: z
                .enum(REPORT_IDS as [string, ...string[]])
                .describe('Which built-in report to run'),
            workId: z.string().optional().describe('Required for work-scoped reports'),
        }),
        execute: async ({ reportId, workId }) => {
            const report = REPORTS.find((r) => r.id === reportId);
            if (!report) return { success: false, error: `Unknown report "${reportId}".` };
            if (report.needsWorkId && !workId) {
                return needsWork(await loadTexts());
            }
            const result = await report.run({ workId, texts: await loadTexts() });
            if ('error' in result) return { success: false, error: result.error };
            return { __canvas: true, artifact: result.artifact };
        },
    });

const listReports = tool({
    description: 'List the built-in reports available to run via run_report.',
    inputSchema: z.object({}),
    execute: async () => ({
        reports: REPORTS.map((r) => ({
            id: r.id,
            title: r.title,
            description: r.description,
            needsWorkId: !!r.needsWorkId,
        })),
    }),
});

/**
 * Generic, parameterised report builder. Covers the long tail of "group X by
 * field Y as a chart" reports without a hardcoded entry for each — the model
 * picks a known-safe list source + a field. Path params are resolved from the
 * source's declared scope (id vs workId).
 */
const REPORT_SOURCES: Record<string, { path: ReportPath; scopeParam?: ReportScope }> = {
    tasks: { path: '/api/tasks' },
    agents: { path: '/api/agents' },
    missions: { path: '/api/me/missions' },
    ideas: { path: '/api/me/work-proposals' },
    works: { path: '/api/works' },
    skills: { path: '/api/skills' },
    notifications: { path: '/api/notifications' },
    webhook_deliveries: { path: '/api/webhooks/deliveries' },
    work_members: {
        path: '/api/works/{workId}/members',
        scopeParam: 'workId',
    },
    work_items: { path: '/api/works/{id}/items', scopeParam: 'id' },
    kb_documents: {
        path: '/api/works/{id}/kb/documents',
        scopeParam: 'id',
    },
    plugins: { path: '/api/plugins' },
    organizations: { path: '/api/organizations' },
    notification_channels: { path: '/api/notification-channels' },
    webhooks: { path: '/api/webhooks' },
    api_keys: { path: '/api/auth/api-keys' },
    templates: { path: '/api/templates' },
    comparisons: { path: '/api/works/{id}/comparisons', scopeParam: 'id' },
    deployments: {
        path: '/api/deploy/works/{id}/deployments',
        scopeParam: 'id',
    },
};
const SOURCE_KEYS = Object.keys(REPORT_SOURCES);

const createBuildReport = (loadTexts: LoadTexts) =>
    tool({
        description:
            'Build an ad-hoc report by grouping a list of your entities by a field and rendering a ' +
            'bar/pie chart in the canvas. Use when no built-in run_report fits. ' +
            `Sources: ${SOURCE_KEYS.join(', ')}. Work-scoped sources (work_members, work_items, ` +
            'kb_documents) need workId. groupBy is the field to count by (e.g. status, priority, role, ' +
            'category, type). After calling, give a one-line summary.',
        inputSchema: z.object({
            source: z
                .enum(SOURCE_KEYS as [string, ...string[]])
                .describe('Which list of entities to group'),
            // Security: reject prototype-polluting keys, abnormally long inputs, and non-identifier characters
            groupBy: z
                .string()
                .max(64)
                .regex(
                    /^[a-zA-Z_][a-zA-Z0-9_.]*$/,
                    'groupBy must be a valid field name (letters, digits, underscores, dots)',
                )
                .describe('Field name to group/count by (e.g. status, priority, role)'),
            chartType: z.enum(['bar', 'pie']).optional(),
            workId: z.string().optional().describe('Required for work-scoped sources'),
        }),
        execute: async ({ source, groupBy, chartType, workId }) => {
            const src = REPORT_SOURCES[source];
            if (!src) return { success: false, error: `Unknown source "${source}".` };
            if (src.scopeParam && !workId) {
                return needsWork(await loadTexts());
            }
            const texts = await loadTexts();
            const res = await callApi({
                method: 'GET',
                path: src.path,
                pathParams: src.scopeParam ? { [src.scopeParam]: workId! } : undefined,
                query: REPORT_QUERIES[src.path],
            });
            if (!res.success)
                return { success: false, error: res.error ?? texts.problem('failed') };
            const rows = reportRows(src.path, res.data);
            if (!rows.length) return { success: false, error: texts.problem('noData') };
            const isSent = rows.some((row) => Object.hasOwn(row, groupBy));
            if (!isSent) {
                return {
                    success: false,
                    error: texts.problem('failed'),
                    hint: `The list has no "${groupBy}". Group by one of: ${groupableFields(rows).join(', ')}.`,
                };
            }
            const holdsIds = rows.some((row) => isRecordId(row[groupBy]));
            if (holdsIds) {
                return {
                    success: false,
                    error: texts.problem('failed'),
                    hint: `"${groupBy}" holds ids, which say nothing to a person. Group by another field, such as status.`,
                };
            }
            const artifact = groupCountChart(
                texts,
                SUBJECTS[src.path],
                inOrderOfTime(rows, groupBy),
                groupBy,
                chartType ?? 'bar',
            );
            return { __canvas: true, artifact };
        },
    });

function cardLocale(pageLocale: string | undefined): Locale {
    if (hasLocale(LOCALES, pageLocale)) return pageLocale;
    return 'en';
}

/** `pageLocale` is the language the page is shown in. Without one we know, the cards are English. */
export function buildReportTools(pageLocale?: string) {
    const locale = cardLocale(pageLocale);
    const loadTexts = async () => createReportTexts(locale, await getMessages({ locale }));
    return {
        runReport: createRunReport(loadTexts),
        listReports,
        buildReport: createBuildReport(loadTexts),
    };
}
