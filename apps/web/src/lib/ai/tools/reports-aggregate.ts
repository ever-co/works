import { randomUUID } from 'node:crypto';
import type { CanvasArtifact } from '@/components/ai/canvas/types';
import type { ReportSubject, ReportTexts } from './report-texts';

/**
 * Pure aggregation helpers for the report engine (no I/O, no `server-only`) so
 * they can be unit-tested directly. `reports.ts` composes these with `callApi`.
 * This is where data-shape bugs hide — keep it tested.
 */

export const LIST_KEYS = [
    'data',
    'items',
    'results',
    'rows',
    'entries',
    'history',
    'tasks',
    'agents',
    'works',
    'missions',
    'notifications',
];

/** Normalise an API response into an array of rows, tolerating common envelopes. */
export function toArray(data: unknown): Record<string, unknown>[] {
    if (Array.isArray(data)) return data as Record<string, unknown>[];
    if (data && typeof data === 'object') {
        const obj = data as Record<string, unknown>;
        for (const key of LIST_KEYS) {
            if (Array.isArray(obj[key])) return obj[key] as Record<string, unknown>[];
        }
        for (const value of Object.values(obj)) {
            if (Array.isArray(value)) return value as Record<string, unknown>[];
        }
    }
    return [];
}

const RECORD_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The id of a record. An id with a meaning, such as `openrouter`, is not one. */
export function isRecordId(value: unknown): boolean {
    return typeof value === 'string' && RECORD_ID.test(value);
}

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** A point in time the way the API sends it: `2026-12-01T00:00:00.000Z`. */
export function isInstant(value: unknown): value is string {
    if (typeof value !== 'string' || !INSTANT.test(value)) return false;
    return !Number.isNaN(Date.parse(value));
}

function timeOf(value: unknown): number {
    return isInstant(value) ? Date.parse(value) : Number.MAX_SAFE_INTEGER;
}

/** Oldest first when the field holds times, so that the days of a chart follow each other. */
export function inOrderOfTime(
    rows: Record<string, unknown>[],
    field: string,
): Record<string, unknown>[] {
    const holdsTimes = rows.some((row) => isInstant(row[field]));
    if (!holdsTimes) return rows;
    return [...rows].sort((a, b) => timeOf(a[field]) - timeOf(b[field]));
}

export function labelize(value: unknown): string {
    if (value === undefined || value === null || value === '') return 'Unknown';
    return String(value)
        .replace(/[_-]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Cents → dollars, rounded; non-numeric → 0. */
export function money(cents: unknown): number {
    const n = typeof cents === 'number' ? cents : Number(cents);
    return Number.isFinite(n) ? Math.round(n) / 100 : 0;
}

export function groupCountChart(
    texts: ReportTexts,
    subject: ReportSubject,
    rows: Record<string, unknown>[],
    field: string,
    chartType: 'bar' | 'pie',
): CanvasArtifact {
    const counts = new Map<string, number>();
    for (const row of rows) {
        const key = texts.value(subject, field, row[field]);
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const data = [...counts.entries()].map(([label, count]) => ({ label, count }));
    return {
        id: randomUUID(),
        kind: 'chart',
        title: texts.titleBy(subject, field),
        chartType,
        xKey: 'label',
        series: [{ key: 'count', label: texts.label('count') }],
        data,
        description: texts.itemsBy(rows.length, field),
    };
}

export const STATUS_ORDER = ['draft', 'pending', 'in_progress', 'blocked', 'completed', 'archived'];

export function boardArtifact(
    texts: ReportTexts,
    subject: ReportSubject,
    rows: Record<string, unknown>[],
    statusField: string,
): CanvasArtifact {
    const byStatus = new Map<string, Record<string, unknown>[]>();
    for (const row of rows) {
        const key = String(row[statusField] ?? 'unknown');
        if (!byStatus.has(key)) byStatus.set(key, []);
        byStatus.get(key)!.push(row);
    }
    const keys = [
        ...STATUS_ORDER.filter((s) => byStatus.has(s)),
        ...[...byStatus.keys()].filter((s) => !STATUS_ORDER.includes(s)),
    ];
    return {
        id: randomUUID(),
        kind: 'kanban',
        title: texts.title(subject, 'board'),
        columns: keys.map((key) => ({
            key,
            label: texts.value(subject, statusField, key),
            cards: (byStatus.get(key) ?? []).map((row) => ({
                title: String(row.title ?? row.name ?? row.slug ?? texts.untitled),
                subtitle: row.priority ? texts.priority(row.priority) : undefined,
            })),
        })),
        description: texts.items(rows.length),
    };
}

export function countStat(
    texts: ReportTexts,
    subject: ReportSubject,
    rows: Record<string, unknown>[],
): CanvasArtifact {
    return {
        id: randomUUID(),
        kind: 'stat',
        title: texts.title(subject, 'total'),
        stats: [{ label: texts.subject(subject), value: rows.length }],
    };
}
