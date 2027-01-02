import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { notStartedTextKey } from '@/lib/scheduled-run-skip';
import type { ScheduleEntry, ScheduleRunNowResult } from '@/lib/api/schedules';

type WorkRunResult = Extract<ScheduleRunNowResult, { kind: 'work-update' | 'data-sync' }>;
type UpdateResult = Extract<ScheduleRunNowResult, { kind: 'work-update' }>;
type SyncResult = Extract<ScheduleRunNowResult, { kind: 'data-sync' }>;

const PLAN_LIMIT = 'PLAN_LIMIT_EXCEEDED';

type SkippedKey = 'synced' | 'syncRetryLater' | 'syncBusy' | 'syncNothing';

const SKIPPED_KEYS: Record<string, SkippedKey> = {
    'no-changes': 'synced',
    'retry-backoff': 'syncRetryLater',
    'sync-in-progress': 'syncBusy',
    'generation-in-progress': 'syncBusy',
    'data-repo-empty': 'syncNothing',
    'no-data-dir': 'syncNothing',
};

/** What the page says about the schedules a Work owns: how a run went, and why a resume did not. */
export function useWorkScheduleMessages(schedule: Pick<ScheduleEntry, 'ownerName' | 'ownerLink'>): {
    announceWorkRun: (result: WorkRunResult) => void;
    explainResumeRefusal: (code: string) => void;
} {
    const t = useTranslations('dashboard.schedules');
    const tNotStarted = useTranslations('dashboard.workDetail.schedule.notStarted');
    const router = useRouter();
    const name = schedule.ownerName;

    const openActivity = {
        action: {
            label: t('workControls.openActivity'),
            onClick: () => router.push(ROUTES.DASHBOARD_ACTIVITY),
        },
    };

    const announceSkippedSync = (reason: string | null) => {
        const known = reason ? SKIPPED_KEYS[reason] : undefined;
        if (known === 'synced') {
            toast.success(t('workControls.synced', { name }));
            return;
        }
        if (known) {
            toast.error(t(`workControls.${known}`, { name }));
            return;
        }
        toast.error(t('workControls.syncSkipped', { name }), openActivity);
    };

    const announceSync = (result: SyncResult) => {
        switch (result.outcome) {
            case 'synced':
                toast.success(t('workControls.synced', { name }));
                return;
            case 'started':
                toast.success(t('workControls.syncStarted', { name }), openActivity);
                return;
            case 'failed':
                toast.error(t('workControls.syncFailed', { name }), openActivity);
                return;
            default:
                announceSkippedSync(result.reason);
        }
    };

    const openSchedule = {
        action: {
            label: t('workControls.openSchedule'),
            onClick: () => router.push(schedule.ownerLink),
        },
    };

    const announceUpdate = (result: UpdateResult) => {
        const openWork = {
            action: {
                label: t('actions.openWork'),
                onClick: () => router.push(ROUTES.DASHBOARD_WORK(result.workId)),
            },
        };
        if (!result.skipped) {
            toast.success(t('workControls.updateStarted', { name }), openWork);
            return;
        }
        const whereToGoOn = result.skipped === 'plan' ? openSchedule : openWork;
        toast.error(tNotStarted(notStartedTextKey(result.skipped)), whereToGoOn);
    };

    const announceWorkRun = (result: WorkRunResult) => {
        if (result.kind === 'data-sync') {
            announceSync(result);
            return;
        }
        announceUpdate(result);
    };

    const explainResumeRefusal = (code: string) => {
        if (code === PLAN_LIMIT) {
            toast.error(t('workControls.planLimit'));
            return;
        }
        toast.error(t('workControls.resumeRefused', { name }), openSchedule);
    };

    return { announceWorkRun, explainResumeRefusal };
}
