'use client';

/**
 * EW-693 / T35 — Client-side allowlist editor.
 *
 * Separated from `page.tsx` (server component) so the table can use
 * client hooks for optimistic updates without forcing the parent to
 * `'use client'`. The server component fetches the initial list and
 * passes it in as `initial`; subsequent mutations call back through
 * the same `pluginAllowlistAPI` helpers via Next.js server actions
 * (here we use straightforward fetch calls — apps/web's existing
 * pattern is to invoke `pluginAllowlistAPI.*` from server actions
 * but the v1 page goes through a thin client-side fetch wrapper to
 * keep the surface contained).
 *
 * Behaviours pinned:
 * - "Add" form requires `packageName` + `versionRange` (matches the
 *   class-validator DTO server-side).
 * - "Enabled" toggle is one click — PATCH with `{ enabled }` only.
 * - "Remove" prompts for confirmation before DELETE.
 * - Errors from the server (the controller returns 401 / 404 / 409)
 *   surface inline below the row that triggered them.
 */

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { answerOfThrownError, useFailedAnswerText } from '@/lib/hooks/use-failed-answer-text';

interface AllowlistEntry {
    id: string;
    packageName: string;
    versionRange: string;
    integrity?: string;
    source: 'npm' | 'github-packages';
    enabled: boolean;
    createdAt: string;
}

interface Props {
    readonly initial: ReadonlyArray<AllowlistEntry>;
}

function send(method: 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown): Promise<Response> {
    return fetch(url, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'include',
    });
}

export function AllowlistManager({ initial }: Props) {
    const t = useTranslations('dashboard.adminPluginAllowlist');
    const [entries, setEntries] = useState<AllowlistEntry[]>([...initial]);
    const [packageName, setPackageName] = useState('');
    const [versionRange, setVersionRange] = useState('');
    const [source, setSource] = useState<'npm' | 'github-packages'>('npm');
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const failedAnswerText = useFailedAnswerText();

    /** Sends one change, then shows it in the list, or says why it was refused. */
    function change(request: () => Promise<Response>, show: (answer: Response) => Promise<void>) {
        const texts = { fallback: t('changeFailed') };
        setError(null);
        startTransition(async () => {
            try {
                const answer = await request();
                if (answer.ok) {
                    await show(answer);
                    return;
                }
                const body: unknown = await answer.json().catch(() => null);
                setError(failedAnswerText({ status: answer.status, body }, texts));
            } catch (err) {
                setError(failedAnswerText(answerOfThrownError(err), texts));
            }
        });
    }

    function addEntry(e: React.FormEvent) {
        e.preventDefault();
        setError(null);
        if (!packageName || !versionRange) {
            setError(t('required'));
            return;
        }
        const entry = { packageName, versionRange, source, enabled: true };
        change(
            () => send('POST', '/api/admin/plugins/allowlist', entry),
            async (answer) => {
                const created = (await answer.json()) as AllowlistEntry;
                setEntries((rows) => [created, ...rows]);
                setPackageName('');
                setVersionRange('');
            },
        );
    }

    function toggleEnabled(row: AllowlistEntry) {
        change(
            () =>
                send('PATCH', `/api/admin/plugins/allowlist/${row.id}`, { enabled: !row.enabled }),
            async (answer) => {
                const next = (await answer.json()) as AllowlistEntry;
                setEntries((rows) => rows.map((r) => (r.id === row.id ? next : r)));
            },
        );
    }

    function remove(row: AllowlistEntry) {
        if (!confirm(t('confirmRemove', { name: row.packageName }))) return;
        change(
            () => send('DELETE', `/api/admin/plugins/allowlist/${row.id}`),
            async () => setEntries((rows) => rows.filter((r) => r.id !== row.id)),
        );
    }

    return (
        <div className="space-y-6">
            <form
                onSubmit={addEntry}
                className="rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900"
            >
                <h2 className="mb-3 text-base font-medium">{t('addTitle')}</h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="text-sm">
                        {t('packageName')}
                        <input
                            value={packageName}
                            onChange={(e) => setPackageName(e.target.value)}
                            dir="ltr"
                            placeholder="@some-vendor/cool-plugin"
                            className="mt-1 w-full rounded border border-gray-300 px-2 py-1 dark:border-gray-600 dark:bg-gray-800"
                        />
                    </label>
                    <label className="text-sm">
                        {t('versionRange')}
                        <input
                            value={versionRange}
                            onChange={(e) => setVersionRange(e.target.value)}
                            dir="ltr"
                            placeholder="^2.0.0"
                            className="mt-1 w-full rounded border border-gray-300 px-2 py-1 dark:border-gray-600 dark:bg-gray-800"
                        />
                    </label>
                    <label className="text-sm">
                        {t('source')}
                        <select
                            value={source}
                            onChange={(e) => setSource(e.target.value as 'npm' | 'github-packages')}
                            className="mt-1 w-full rounded border border-gray-300 px-2 py-1 dark:border-gray-600 dark:bg-gray-800"
                        >
                            <option value="npm">npm</option>
                            <option value="github-packages">GitHub Packages</option>
                        </select>
                    </label>
                </div>
                <div className="mt-3 flex items-center justify-between">
                    <button
                        type="submit"
                        disabled={pending}
                        className="rounded bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-black disabled:opacity-50 dark:bg-white dark:text-gray-900"
                    >
                        {pending ? t('saving') : t('submit')}
                    </button>
                </div>
            </form>

            {error ? (
                <div
                    role="alert"
                    className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-700 dark:bg-red-900/30 dark:text-red-200"
                >
                    {error}
                </div>
            ) : null}

            <div className="overflow-x-auto">
                <table className="w-full divide-y divide-gray-200 text-start text-sm dark:divide-gray-700">
                    <thead className="text-xs uppercase text-gray-500 dark:text-gray-400">
                        <tr>
                            <th className="py-2 pe-4">{t('package')}</th>
                            <th className="py-2 pe-4">{t('versionRange')}</th>
                            <th className="py-2 pe-4">{t('source')}</th>
                            <th className="py-2 pe-4">{t('enabled')}</th>
                            <th className="py-2 text-end">{t('actions')}</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                        {entries.length === 0 ? (
                            <tr>
                                <td colSpan={5} className="py-8 text-center text-gray-500">
                                    {t('empty')}
                                </td>
                            </tr>
                        ) : (
                            entries.map((row) => (
                                <tr key={row.id}>
                                    <td className="py-2 pe-4 font-mono text-xs">
                                        <bdi dir="ltr">{row.packageName}</bdi>
                                    </td>
                                    <td className="py-2 pe-4 font-mono text-xs">
                                        <bdi dir="ltr">{row.versionRange}</bdi>
                                    </td>
                                    <td className="py-2 pe-4">{row.source}</td>
                                    <td className="py-2 pe-4">
                                        <button
                                            type="button"
                                            onClick={() => toggleEnabled(row)}
                                            disabled={pending}
                                            className={`rounded px-2 py-0.5 text-xs ${
                                                row.enabled
                                                    ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200'
                                                    : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                                            }`}
                                        >
                                            {row.enabled ? t('enabled') : t('disabled')}
                                        </button>
                                    </td>
                                    <td className="py-2 text-end">
                                        <button
                                            type="button"
                                            onClick={() => remove(row)}
                                            disabled={pending}
                                            className="text-xs text-red-700 hover:underline dark:text-red-300"
                                        >
                                            {t('remove')}
                                        </button>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
