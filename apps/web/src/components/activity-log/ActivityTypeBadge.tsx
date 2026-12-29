'use client';

import { useTranslations } from 'next-intl';
import { ACTIVITY_TYPE_KEYS } from '@/lib/activity-types';

const TYPE_COLORS: Record<string, string> = {
    generation: 'bg-purple-50 text-purple-700 dark:bg-purple-900/20 dark:text-purple-300',
    comparison_generation:
        'bg-purple-50 text-purple-700 dark:bg-purple-900/20 dark:text-purple-300',
    deployment: 'bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300',
    // APW-11 (XC-24) — the launcher's exposure changes (`app_launcher`, the
    // `ActivityActionType.APP_LAUNCHER` member). `sky` is the one palette the
    // table had not used, so a launcher row is distinguishable at a glance from
    // the deploy/plugin/member rows it sits between.
    app_launcher: 'bg-sky-50 text-sky-700 dark:bg-sky-900/20 dark:text-sky-300',
    // APW-02 (R-2) — the fork lifecycle's three families: readiness
    // (`app_fork`), Actions hygiene (`app_actions`) and upstream sync
    // (`app_upstream`), each with its own colour so a person can tell a fork
    // timeout from a workflow-disabling pass from a sync at a glance. The three
    // palettes are ones the table had not used.
    app_fork: 'bg-violet-50 text-violet-700 dark:bg-violet-900/20 dark:text-violet-300',
    app_actions: 'bg-teal-50 text-teal-700 dark:bg-teal-900/20 dark:text-teal-300',
    app_upstream: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-900/20 dark:text-cyan-300',
    // APW-08 (CONTRACTS §6) — an App Work change's delivery chain (`app.change.*`: merged,
    // progressed, live, failed, closed, follow-up opened). `blue` with the deployments it ends in.
    app_change: 'bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300',
    work_created: 'bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300',
    work_updated: 'bg-yellow-50 text-yellow-700 dark:bg-yellow-900/20 dark:text-yellow-300',
    work_deleted: 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300',
    plugin_enabled: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-900/20 dark:text-indigo-300',
    plugin_disabled: 'bg-gray-50 text-gray-700 dark:bg-gray-900/20 dark:text-gray-300',
    plugin_configured: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-900/20 dark:text-indigo-300',
    member_invited: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-900/20 dark:text-cyan-300',
    member_role_changed: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-900/20 dark:text-cyan-300',
    member_removed: 'bg-orange-50 text-orange-700 dark:bg-orange-900/20 dark:text-orange-300',
    member_left: 'bg-orange-50 text-orange-700 dark:bg-orange-900/20 dark:text-orange-300',
    schedule_created: 'bg-teal-50 text-teal-700 dark:bg-teal-900/20 dark:text-teal-300',
    schedule_executed: 'bg-teal-50 text-teal-700 dark:bg-teal-900/20 dark:text-teal-300',
    schedule_skipped: 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300',
    schedule_auto_paused: 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300',
    schedule_duplicated: 'bg-teal-50 text-teal-700 dark:bg-teal-900/20 dark:text-teal-300',
    schedule_reassigned: 'bg-teal-50 text-teal-700 dark:bg-teal-900/20 dark:text-teal-300',
    import: 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300',
    works_config_sync: 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300',
    user_signup: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300',
    user_login: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300',
    password_changed: 'bg-rose-50 text-rose-700 dark:bg-rose-900/20 dark:text-rose-300',
    // APW-12 (Ever ID, T49) — the connected-identity lifecycle, the sign-out a
    // provider notice causes, delegated reads and configuration changes (FR-49).
    // Sign-out sits with the sign-in family (emerald); the configuration change
    // with the plugin configuration it is (indigo); the rest use palettes the
    // table had not used, so each row is distinguishable at a glance — and the
    // label, not the colour, carries the meaning.
    identity_linked: 'bg-lime-50 text-lime-700 dark:bg-lime-900/20 dark:text-lime-300',
    identity_unlinked: 'bg-pink-50 text-pink-700 dark:bg-pink-900/20 dark:text-pink-300',
    user_logout: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300',
    delegated_access: 'bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-900/20 dark:text-fuchsia-300',
    identity_provider_config_changed:
        'bg-indigo-50 text-indigo-700 dark:bg-indigo-900/20 dark:text-indigo-300',
    // The agent and task rows the API writes for a person's own actions: the
    // same palettes as the Work lifecycle and the schedule rows they sit beside.
    agent_created: 'bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300',
    agent_archived: 'bg-gray-50 text-gray-700 dark:bg-gray-900/20 dark:text-gray-300',
    agent_deleted: 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300',
    task_blocker_removed:
        'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300',
    task_recurrence_fired: 'bg-teal-50 text-teal-700 dark:bg-teal-900/20 dark:text-teal-300',
};

const DEFAULT_COLOR = 'bg-gray-50 text-gray-700 dark:bg-gray-900/20 dark:text-gray-300';

/**
 * A translated label keeps the letter case its locale wrote ("Work erstellt",
 * "Tâche créée"); only the raw value of an unmapped type is capitalized.
 */
function letterCaseClass(i18nKey: string | undefined): string {
    if (i18nKey) {
        return 'normal-case';
    }
    return 'capitalize';
}

/** The name of an activity type in the page's language, or its raw value when no text names it. */
export function useActivityTypeLabel(): (actionType: string) => string {
    const t = useTranslations('dashboard.activity');

    return (actionType) => {
        const i18nKey = ACTIVITY_TYPE_KEYS[actionType];
        // Use translated label when available, fall back to formatted raw value
        return i18nKey ? t(`filters.types.${i18nKey}` as any) : actionType.replace(/_/g, ' ');
    };
}

export function ActivityTypeBadge({ actionType }: { actionType: string }) {
    const typeLabel = useActivityTypeLabel();
    const color = TYPE_COLORS[actionType] || DEFAULT_COLOR;
    const i18nKey = ACTIVITY_TYPE_KEYS[actionType];
    const label = typeLabel(actionType);

    return (
        <span
            className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${letterCaseClass(i18nKey)} ${color}`}
        >
            {label}
        </span>
    );
}
