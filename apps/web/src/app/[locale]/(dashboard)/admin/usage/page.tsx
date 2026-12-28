import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { adminUsageAPI, type AdminUsageResponse } from '@/lib/api/budgets';
import { formatPeriodMonth } from '@/lib/api/credits.shared';
import { authAPI } from '@/lib/api';
import { notFoundOrThrow } from '@/lib/api/not-found-or-throw';
import { formatMoneyCents } from '@/lib/utils/money';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.adminUsage');
    return { title: t('title') };
}

/**
 * EW-602 — Self-hosted platform-admin view: cross-user × cross-Work
 * spend for the current billing period. Lives at /admin/usage.
 *
 * The backend's IsPlatformAdminGuard returns 403 to non-admin users.
 * Here a refusal becomes the ordinary 404 page, which keeps the route
 * invisible to regular users without leaking its existence via a
 * distinctive error message. An API that does not answer looks the same
 * to everyone: the error page, with a way to try again.
 */
export default async function AdminUsagePage() {
    const t = await getTranslations('dashboard.adminUsage');
    const locale = await getLocale();

    // Security: defense-in-depth — when the profile DTO carries
    // `isPlatformAdmin`, short-circuit to notFound() for non-admins so
    // the route stays invisible without an admin-API round-trip.
    //
    // Important: `/api/auth/profile` is a WHITELIST projection (EW-722
    // Wave M #156) that intentionally strips `isPlatformAdmin` per the
    // controller's "operational state must never leave the server"
    // rule. Until that projection is revisited, the field is always
    // `undefined` on the response — so we check for an EXPLICIT
    // `false` here, not a truthy/falsy split. Otherwise the early-out
    // would fire for every visitor (including actual admins) and the
    // page would never render. The backend `IsPlatformAdminGuard` on
    // `AdminUsageController` remains the authoritative gate — when
    // the admin-API call below fires, a non-admin caller still 403s
    // and falls into the catch → 404.
    const profile = await authAPI.getProfile().catch(() => null);
    if (profile?.isPlatformAdmin === false) {
        notFound();
    }

    let data: AdminUsageResponse;
    try {
        data = await adminUsageAPI.list();
    } catch (error) {
        notFoundOrThrow(error);
    }

    return (
        <div className="space-y-6">
            <header>
                <h1 className="text-2xl font-semibold text-text dark:text-text-dark">
                    {t('title')}
                </h1>
                <p className="mt-1 text-sm text-text-secondary dark:text-text-secondary-dark">
                    {t('description')}
                </p>
            </header>

            <div className="rounded-md p-1 border border-card-border dark:border-border-dark">
                <div className="rounded-sm p-5 bg-card dark:bg-surface-secondary-dark border border-card-border dark:border-border-dark">
                    <div className="flex items-baseline justify-between mb-4">
                        <p className="text-sm text-text-muted dark:text-text-muted-dark">
                            {t('periodLabel', {
                                period: formatPeriodMonth(data.periodStart, locale),
                            })}
                        </p>
                        <p className="text-sm font-medium text-text dark:text-text-dark">
                            {t('totalSpend', {
                                amount: formatMoneyCents(data.totalSpendCents, 'usd', locale),
                            })}
                        </p>
                    </div>

                    {data.rows.length === 0 ? (
                        <p className="text-sm text-text-muted dark:text-text-muted-dark">
                            {t('empty')}
                        </p>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="text-start text-xs uppercase tracking-wide text-text-muted dark:text-text-muted-dark">
                                        <th className="pb-2">{t('columnUser')}</th>
                                        <th className="pb-2">{t('columnEmail')}</th>
                                        <th className="pb-2">{t('columnWork')}</th>
                                        <th className="pb-2 text-end">{t('columnUnits')}</th>
                                        <th className="pb-2 text-end">{t('columnCost')}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-card-border dark:divide-border-dark">
                                    {data.rows.map((row) => (
                                        <tr key={`${row.userId}:${row.workId}`}>
                                            <td className="py-2 text-text dark:text-text-dark">
                                                {row.username}
                                            </td>
                                            <td className="py-2 text-text-muted dark:text-text-muted-dark">
                                                {row.email ?? '—'}
                                            </td>
                                            <td className="py-2 text-text dark:text-text-dark">
                                                {row.workName}
                                            </td>
                                            <td className="py-2 text-end text-text dark:text-text-dark">
                                                {row.units.toLocaleString(locale)}
                                            </td>
                                            <td className="py-2 text-end text-text dark:text-text-dark">
                                                {formatMoneyCents(row.costCents, 'usd', locale)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
