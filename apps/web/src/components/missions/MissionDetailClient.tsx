'use client';

import { RecordVisibilityPanel } from '@/components/record-visibility';
import { useEffect, useMemo, useState, useTransition } from 'react';
import {
    ArrowRight,
    BarChart3,
    CalendarClock,
    CheckCircle2,
    ChevronLeft,
    GitFork,
    Lightbulb,
    Pause,
    Pencil,
    Play,
    PlayCircle,
    Settings as SettingsIcon,
    Target,
    Trash2,
    TriangleAlertIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Link, useRouter } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import type { FieldNumber } from '@/lib/hooks/use-number-value';
import { useNumbersToSave } from '@/lib/hooks/use-numbers-to-save';
import { cn } from '@/lib/utils/cn';
import { MissionStatusPill } from './MissionStatusPill';
import { Checkbox } from '@/components/ui/checkbox';
import {
    attachUploadToMissionAction,
    cloneMissionAction,
    completeMissionAction,
    deleteMissionAction,
    detachMissionAttachmentAction,
    pauseMissionAction,
    resumeMissionAction,
    runMissionNowAction,
    updateMissionAction,
} from '@/app/actions/dashboard/missions';
import type {
    Mission,
    MissionAttachmentRow,
    MissionGoalLinkDto,
    MissionOutcome,
    MissionType,
    MissionWorkRelationDto,
    OwnerBudgetSummary,
    UpdateMissionInput,
} from '@/lib/api/missions';
import type { WorkProposal } from '@/lib/api/work-proposals';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { useLostStartToast } from '@/lib/hooks/use-lost-start-toast';
import { isLostAnswer } from '@/lib/lost-answer';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { IdeaCard } from '@/components/ideas';
import { MissionAttachedWorksPanel, type AttachableWorkOption } from './MissionAttachedWorksPanel';
import { MissionOutputCard } from './MissionOutputCard';
import { missionTaskOutputWorks } from './mission-task-output-works';
import { MissionTasksOnWorksPanel } from './MissionTasksOnWorksPanel';
import { MissionGoalsPanel, type AttachableGoalOption } from './MissionGoalsPanel';
import { BudgetSummaryCard } from '@/components/budgets';
import { EntityAttachmentsSection } from '@/components/common/EntityAttachmentsSection';
import { CollapsibleMarkdown } from '@/components/markdown/CollapsibleMarkdown';
import { MISSION_TITLE_MAX_LENGTH, MissionEditDialog } from './MissionEditDialog';
import { MissionActivityPanel } from './MissionActivityPanel';
import { MissionGuardrailsCard } from './MissionGuardrailsCard';
import { MissionLiveRunsPanel } from './MissionLiveRunsPanel';
import { MissionScheduleFields } from './MissionScheduleFields';
import { MissionSpendHistory } from './MissionSpendHistory';
import { MissionTeamPanel } from './MissionTeamPanel';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import { Select } from '@/components/ui/select';
import { ShowDateTime } from '@/components/ui/show-datetime';

export interface MissionDetailClientProps {
    mission: Mission;
    ideas: WorkProposal[];
    sourceMission?: Mission | null;
    inheritedIdeas?: WorkProposal[];
    budget?: OwnerBudgetSummary | null;
    attachments?: ReadonlyArray<MissionAttachmentRow>;
    /** PR-2 — explicit `mission_works` edges for the "Attached Works" panel. */
    workRelations?: MissionWorkRelationDto[];
    /** PR-2 — the caller's Works, feeding the "Attach Work" select. */
    attachableWorks?: ReadonlyArray<AttachableWorkOption>;
    /** Goals & Metrics PR-8 — `mission_goals` edges for the "Goals" panel. */
    goalLinks?: ReadonlyArray<MissionGoalLinkDto>;
    /** Goals & Metrics PR-8 — the caller's Goals, feeding the "Attach Goal" select. */
    attachableGoals?: ReadonlyArray<AttachableGoalOption>;
    /**
     * Whether the viewer may change this Mission (the owner — the API's
     * record-visibility answer). Gates every action of the head, the settings and the
     * cap per run; defaults to `true` so the API stays the one that refuses when the
     * answer is unknown.
     */
    canEdit?: boolean;
}

const RUNNABLE_STATUSES = new Set(['active', 'paused']);
const PAUSABLE_STATUSES = new Set(['active']);
// PR-3 — FAILED Missions can be revived (mirrors the agent-side
// RESUMABLE_STATUSES in packages/agent/src/missions/missions.service.ts).
const RESUMABLE_STATUSES = new Set(['paused', 'failed']);
const COMPLETABLE_STATUSES = new Set(['active', 'paused']);

// PR-3 — the 5 recordable conclusion verdicts (MissionOutcome), in the
// order the Complete dialog offers them. '' = "no verdict" (default).
const MISSION_OUTCOMES: readonly MissionOutcome[] = [
    'succeeded',
    'partially_succeeded',
    'failed',
    'cancelled',
    'superseded',
];

// Outcome-badge recoloring, mirroring the STATUS_STYLES palette used
// by StatusPill so verdict pills read consistently next to status pills.
const OUTCOME_STYLES: Record<MissionOutcome, string> = {
    succeeded: 'bg-success/10 text-success border-success/20',
    partially_succeeded: 'bg-warning/10 text-warning border-warning/20',
    failed: 'bg-danger/10 text-danger border-danger/20',
    cancelled:
        'bg-surface-secondary text-text-muted border-border/70 dark:bg-surface-secondary-dark',
    superseded: 'bg-info/10 text-info border-info/20',
};

// ─── Shared button classes ────────────────────────────────────────────────

const btn =
    'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-border dark:border-border-dark text-text dark:text-text-dark hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed';

const btnDanger =
    'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-danger/30 dark:border-danger/20 text-danger hover:bg-danger/5 dark:hover:bg-danger/10 transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed';

// ─── Section header helper ────────────────────────────────────────────────

/**
 * Neutral icon-tile styling shared by every section header on this page.
 *
 * Sections used to each carry their own accent (amber Ideas, violet Live
 * runs, emerald Goals, primary Works, …), which made a page of ten cards
 * read as ten unrelated widgets and spent the palette's semantic colors —
 * success, warning, info — on decoration rather than on state. Those
 * colors now appear only where they mean something: the status and
 * outcome pills. The tile is design-system surface + border, the glyph
 * secondary text.
 */
const SECTION_ICON_TILE =
    'bg-surface-secondary dark:bg-surface-secondary-dark border-border/60 dark:border-border-dark/60';

const SECTION_ICON_GLYPH = 'text-text-secondary dark:text-text-secondary-dark';

function SectionHeader({
    icon: Icon,
    title,
    count,
}: {
    icon: React.ComponentType<{ className?: string }>;
    title: string;
    count?: number;
}) {
    return (
        <div className="flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
                <div
                    className={cn(
                        'w-7 h-7 rounded-md flex items-center justify-center shrink-0 border',
                        SECTION_ICON_TILE,
                    )}
                >
                    <Icon className={cn('w-3.5 h-3.5', SECTION_ICON_GLYPH)} />
                </div>
                <h2 className="text-sm font-semibold text-text dark:text-text-dark">{title}</h2>
            </div>
            {count !== undefined && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full border border-border dark:border-border-dark text-text-muted dark:text-text-muted-dark bg-surface-secondary dark:bg-surface-secondary-dark tabular-nums">
                    {count}
                </span>
            )}
        </div>
    );
}

const sectionCard =
    'rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5';

// ─── Component ───────────────────────────────────────────────────────────

export function MissionDetailClient({
    mission: initial,
    ideas,
    sourceMission = null,
    inheritedIdeas = [],
    budget = null,
    attachments = [],
    workRelations = [],
    attachableWorks = [],
    goalLinks = [],
    attachableGoals = [],
    canEdit = true,
}: MissionDetailClientProps) {
    const t = useTranslations('dashboard.missionDetail');
    const answerOf = useAnswerOf();
    const tellLostStart = useLostStartToast();
    const router = useRouter();

    const [mission, setMission] = useState<Mission>(initial);
    // The search box can pause or resume this Mission and then refresh the page.
    useEffect(() => setMission(initial), [initial]);
    const [pendingLifecycle, startLifecycle] = useTransition();
    const [pendingSettings, startSettings] = useTransition();
    const [pendingRunNow, startRunNow] = useTransition();
    const [pendingDelete, startDelete] = useTransition();
    const [pendingClone, startClone] = useTransition();

    // Counts the actions of this page that write an event, so that the Activity box reads again.
    const [activityVersion, setActivityVersion] = useState(0);
    const noteNewActivity = () => setActivityVersion((version) => version + 1);

    const [editOpen, setEditOpen] = useState(false);
    const [cloneOpen, setCloneOpen] = useState(false);
    const [cloneTitleDraft, setCloneTitleDraft] = useState('');
    const copyTitle = t('clone.copyOf', { title: mission.title }).slice(
        0,
        MISSION_TITLE_MAX_LENGTH,
    );

    const [deleteOpen, setDeleteOpen] = useState(false);
    const [deleteError, setDeleteError] = useState<string | null>(null);

    // PR-3 — Complete dialog: outcome verdict select ('' = no verdict).
    const [completeOpen, setCompleteOpen] = useState(false);
    const [outcomeDraft, setOutcomeDraft] = useState<'' | MissionOutcome>('');

    const [typeDraft, setTypeDraft] = useState<MissionType>(mission.type);
    const [scheduleDraft, setScheduleDraft] = useState<string>(mission.schedule ?? '');
    const [scheduleAsked, setScheduleAsked] = useState(false);
    const isScheduleEmpty = typeDraft === 'scheduled' && scheduleDraft.trim() === '';
    const [autoBuildDraft, setAutoBuildDraft] = useState<boolean>(mission.autoBuildWorks);
    const [capInherit, setCapInherit] = useState<boolean>(mission.outstandingIdeasCap === null);
    const [capValue, setCapValue] = useState<FieldNumber>(mission.outstandingIdeasCap ?? 20);
    const numbersToSave = useNumbersToSave();

    const acceptedWorkLinks = useMemo(
        () =>
            ideas
                .filter(
                    (i) =>
                        i.status === 'accepted' &&
                        typeof i.acceptedWorkId === 'string' &&
                        i.acceptedWorkId.length > 0,
                )
                .map((i) => ({
                    ideaId: i.id,
                    ideaTitle: i.title,
                    workId: i.acceptedWorkId as string,
                })),
        [ideas],
    );

    const inheritedWorkLinks = useMemo(
        () =>
            inheritedIdeas
                .filter(
                    (i) =>
                        i.status === 'accepted' &&
                        typeof i.acceptedWorkId === 'string' &&
                        i.acceptedWorkId.length > 0,
                )
                .map((i) => ({
                    ideaId: i.id,
                    ideaTitle: i.title,
                    workId: i.acceptedWorkId as string,
                })),
        [inheritedIdeas],
    );

    // What the attached Works mean for the Output card's Task output: is there an App or
    // Repository Work to file on, and is one a Repository Work with its Task isolation off?
    const taskOutputWorks = missionTaskOutputWorks(workRelations);

    const saveSettings = () => {
        setScheduleAsked(isScheduleEmpty);
        if (isScheduleEmpty) return;
        const numbers = numbersToSave({
            cap: {
                label: t('fields.outstandingCap'),
                value: capValue,
                isNeeded: !capInherit,
                isHidden: capInherit,
            },
        });
        if (!numbers) return;
        const changes: UpdateMissionInput = {
            schedule: typeDraft === 'scheduled' ? scheduleDraft.trim() : null,
            autoBuildWorks: autoBuildDraft,
            outstandingIdeasCap: capInherit ? null : numbers.cap,
        };
        if (typeDraft !== mission.type) changes.type = typeDraft;
        startSettings(async () => {
            try {
                const updated = await updateMissionAction(mission.id, changes);
                setMission(updated);
                toast.success(t('toasts.settingsSaved'));
            } catch (err) {
                toast.error(readableErrorMessage(err, t('toasts.settingsError')));
            }
        });
    };

    const transition = (verb: 'pause' | 'resume' | 'complete', action: () => Promise<Mission>) => {
        startLifecycle(async () => {
            try {
                const updated = await answerOf(action(), { canRepeat: true });
                if (isLostAnswer(updated)) {
                    toast.error(updated.error);
                    return;
                }
                setMission(updated);
                noteNewActivity();
                toast.success(t(`toasts.${verb}d`));
            } catch (err) {
                toast.error(readableErrorMessage(err, t(`toasts.${verb}Error`)));
            }
        });
    };

    // PR-3 — Closing the complete dialog without completing (Cancel, Escape,
    // outside click) resets the draft so a stale verdict is never pre-selected
    // the next time the dialog opens.
    const handleCompleteOpenChange = (open: boolean) => {
        setCompleteOpen(open);
        if (!open) setOutcomeDraft('');
    };

    // PR-3 — Complete goes through the dialog so the human can record an
    // optional conclusion verdict. '' ("no verdict") sends no outcome,
    // which is exactly today's behavior.
    const handleComplete = () => {
        startLifecycle(async () => {
            try {
                const updated = await completeMissionAction(
                    mission.id,
                    outcomeDraft === '' ? undefined : outcomeDraft,
                );
                setMission(updated);
                noteNewActivity();
                setCompleteOpen(false);
                setOutcomeDraft('');
                toast.success(t('toasts.completed'));
            } catch (err) {
                toast.error(readableErrorMessage(err, t('toasts.completeError')));
            }
        });
    };

    const lookForRun = () => {
        noteNewActivity();
        router.refresh();
    };

    const runNow = () => {
        startRunNow(async () => {
            try {
                const result = await answerOf(runMissionNowAction(mission.id));
                if (isLostAnswer(result)) {
                    tellLostStart(result.error, lookForRun);
                    return;
                }
                noteNewActivity();
                // APW-08 (review of #3061) — a `both` Mission that spawned Ideas AND filed Tasks
                // says so, instead of naming only the Ideas half.
                const toastStatus =
                    result.status === 'spawned' && (result.tasksFiled ?? 0) > 0
                        ? 'spawned-and-tasks-filed'
                        : result.status;
                const key = `toasts.runNow.${toastStatus}` as const;
                try {
                    toast.success(t(key));
                } catch {
                    toast.success(t('toasts.runNowStatus', { status: result.status }));
                }
            } catch (err) {
                toast.error(readableErrorMessage(err, t('toasts.runNowError')));
            }
        });
    };

    const handleClone = () => {
        startClone(async () => {
            try {
                const result = await cloneMissionAction(
                    mission.id,
                    cloneTitleDraft.trim() || copyTitle,
                );
                toast.success(
                    t('toasts.cloned', {
                        ideasCloned: result.ideasCloned,
                        ideasSkipped: result.ideasSkipped,
                    }),
                );
                setCloneOpen(false);
                setCloneTitleDraft('');
                router.push(ROUTES.DASHBOARD_MISSION(result.mission.id));
            } catch (err) {
                toast.error(readableErrorMessage(err, t('toasts.cloneError')));
            }
        });
    };

    const openDelete = () => {
        setDeleteError(null);
        setDeleteOpen(true);
    };

    const closeDelete = () => {
        if (pendingDelete) return;
        setDeleteOpen(false);
        setDeleteError(null);
    };

    const handleDelete = () => {
        setDeleteError(null);
        startDelete(async () => {
            try {
                await deleteMissionAction(mission.id);
                toast.success(t('toasts.deleted'));
                router.push(ROUTES.DASHBOARD_MISSIONS);
            } catch (err) {
                setDeleteError(readableErrorMessage(err, t('deleteDialog.error')));
            }
        });
    };

    const canPause = canEdit && PAUSABLE_STATUSES.has(mission.status);
    const canResume = canEdit && RESUMABLE_STATUSES.has(mission.status);
    const canComplete = canEdit && COMPLETABLE_STATUSES.has(mission.status);
    const canRunNow = canEdit && RUNNABLE_STATUSES.has(mission.status);
    const isScheduled = mission.type === 'scheduled';

    return (
        <div className="w-full p-6 max-w-screen-2xl mx-auto space-y-6 wrap-break-word">
            {/* ── Header ───────────────────────────────────────────────────── */}
            <div>
                {/* Top bar — every action on the page lives here, on the
                    breadcrumb line, as a single non-wrapping row: Run now,
                    Clone, the lifecycle verbs, then Delete behind a divider so
                    the destructive intent never reads as part of the same
                    group. Icons match how the rest of the app already draws
                    these verbs: `PlayCircle` is the "Run now" glyph in
                    WorkScheduleCard and TaskRunControls, and `GitFork` is the
                    clone glyph on the "Cloned" badge below and on MissionCard. */}
                <div className="flex items-center justify-between gap-3">
                    <Link
                        href={ROUTES.DASHBOARD_MISSIONS}
                        className="inline-flex min-w-0 items-center gap-1 text-xs text-text-muted dark:text-text-muted-dark hover:text-text dark:hover:text-text-dark transition-colors"
                    >
                        <ChevronLeft className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" />
                        <span className="truncate">{t('backToMissions')}</span>
                    </Link>

                    {/* No wrapping here: the buttons hold one line and the
                        back link truncates instead — it is the one element on
                        this row that can lose characters without losing
                        meaning. Below the widest breakpoints the row scrolls
                        sideways rather than breaking onto a second line, and
                        the vertical padding keeps focus rings unclipped. */}
                    <div className="flex min-w-0 items-center gap-2 overflow-x-auto py-0.5">
                        {canRunNow && (
                            <button
                                type="button"
                                onClick={runNow}
                                disabled={pendingRunNow}
                                className={cn(btn, 'shrink-0')}
                            >
                                <PlayCircle className="w-3.5 h-3.5" />
                                {t('actions.runNow')}
                            </button>
                        )}
                        {canEdit && (
                            <button
                                type="button"
                                data-testid="mission-edit-button"
                                onClick={() => setEditOpen(true)}
                                className={cn(btn, 'shrink-0')}
                            >
                                <Pencil className="w-3.5 h-3.5" />
                                {t('actions.edit')}
                            </button>
                        )}
                        {canEdit && (
                            <button
                                type="button"
                                onClick={() => setCloneOpen(true)}
                                disabled={pendingClone}
                                className={cn(btn, 'shrink-0')}
                            >
                                <GitFork className="w-3.5 h-3.5" />
                                {t('actions.clone')}
                            </button>
                        )}
                        {canPause && (
                            <button
                                type="button"
                                onClick={() =>
                                    transition('pause', () => pauseMissionAction(mission.id))
                                }
                                disabled={pendingLifecycle}
                                className={cn(btn, 'shrink-0')}
                            >
                                <Pause className="w-3.5 h-3.5" />
                                {t('actions.pause')}
                            </button>
                        )}
                        {canResume && (
                            <button
                                type="button"
                                onClick={() =>
                                    transition('resume', () => resumeMissionAction(mission.id))
                                }
                                disabled={pendingLifecycle}
                                className={cn(btn, 'shrink-0')}
                            >
                                <Play className="w-3.5 h-3.5" />
                                {t('actions.resume')}
                            </button>
                        )}
                        {canComplete && (
                            <button
                                type="button"
                                onClick={() => setCompleteOpen(true)}
                                disabled={pendingLifecycle}
                                className={cn(btn, 'shrink-0')}
                            >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {t('actions.complete')}
                            </button>
                        )}
                        {canEdit && (
                            <>
                                <span
                                    aria-hidden
                                    className="h-5 w-px shrink-0 bg-border dark:bg-border-dark"
                                />
                                <button
                                    type="button"
                                    data-testid="mission-delete-button"
                                    onClick={openDelete}
                                    disabled={pendingDelete}
                                    className={cn(btnDanger, 'shrink-0')}
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    {t('actions.delete')}
                                </button>
                            </>
                        )}
                    </div>
                </div>

                {/* Icon + title + badges + description — the actions that used
                    to share this row now all live in the top bar above. */}
                <div className="mt-3 flex items-start gap-3 min-w-0">
                    {/* The one accented tile left on the page, and it uses
                            the `concept-missions` token every other Mission
                            surface uses (MissionCard, MissionsList,
                            NewMissionForm, PageHeader) — this page was the
                            only one painting the entity icon `warning`. */}
                    <div className="shrink-0 w-10 h-10 rounded-xl bg-concept-missions/10 border border-concept-missions/20 flex items-center justify-center">
                        <Target className="w-5 h-5 text-concept-missions" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <h1 className="text-2xl font-semibold text-text dark:text-text-dark leading-tight">
                            {mission.title}
                        </h1>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <MissionStatusPill status={mission.status} />
                            {mission.outcome && (
                                <span
                                    title={t('outcomeTooltip')}
                                    className={cn(
                                        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                                        OUTCOME_STYLES[mission.outcome],
                                    )}
                                >
                                    <CheckCircle2 className="w-3 h-3" />
                                    {t(`outcomes.${mission.outcome}`)}
                                </span>
                            )}
                            {mission.completedAt && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-border dark:border-border-dark bg-surface dark:bg-surface-dark px-2 py-0.5 text-[11px] font-medium text-text-muted dark:text-text-muted-dark">
                                    {t('completedAtLabel')}{' '}
                                    <ShowDateTime value={mission.completedAt} />
                                </span>
                            )}
                            <span
                                className={cn(
                                    'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                                    isScheduled
                                        ? 'border-info/30 bg-info/8 dark:bg-info/12 text-info'
                                        : 'border-border dark:border-border-dark bg-surface dark:bg-surface-dark text-text-muted dark:text-text-muted-dark',
                                )}
                            >
                                {isScheduled && <CalendarClock className="w-3 h-3" />}
                                {t(isScheduled ? 'badges.scheduled' : 'badges.oneShot')}
                            </span>
                            {mission.sourceMissionId && (
                                <span
                                    title={t('badges.clonedTooltip')}
                                    className="inline-flex items-center gap-1 rounded-full border border-border dark:border-border-dark bg-surface dark:bg-surface-dark px-2 py-0.5 text-[11px] font-medium text-text-muted dark:text-text-muted-dark"
                                >
                                    <GitFork className="w-3 h-3" />
                                    {t('badges.cloned')}
                                </span>
                            )}
                        </div>
                        {/* Markdown, clamped with "Show more" when long, so a
                            structured description never pushes the panels
                            below off the screen. */}
                        {mission.description && (
                            <CollapsibleMarkdown
                                content={mission.description}
                                className="mt-2.5 max-w-3xl"
                                data-testid="mission-description"
                            />
                        )}
                    </div>
                </div>
            </div>

            {/* ── Body ─────────────────────────────────────────────────────
                Two tracks on wide viewports: the left column carries what the
                Mission *is about* (Goals → Ideas → Works → Attachments), the
                right rail carries what it *costs and runs on* plus its
                configuration. Below @5xl the grid collapses to one column and
                the DOM order still reads content-first, config-last. */}
            <div className="grid items-start gap-5 @5xl/main:grid-cols-12">
                {/* ── Content column ───────────────────────────────────── */}
                <div className="min-w-0 space-y-5 @5xl/main:col-span-8">
                    {/* ── Goals (mission_goals edges, Goals & Metrics PR-8) ─ */}
                    <MissionGoalsPanel
                        missionId={mission.id}
                        initialLinks={goalLinks}
                        attachableGoals={attachableGoals}
                    />

                    {/* ── Attached Works (explicit mission_works edges, PR-2)
                        Sits directly under Goals: both are the human's
                        explicit "this Mission is wired to that" edges, and
                        both carry an attach control — keeping them adjacent
                        means one place to wire a Mission up, instead of
                        splitting the two attach affordances across the page. */}
                    <MissionAttachedWorksPanel
                        missionId={mission.id}
                        initialRelations={workRelations}
                        attachableWorks={attachableWorks}
                    />

                    {/* ── Tasks on attached Works (APW-08 T36, FR-55) — only once the Mission
                        files Tasks: an `ideas` Mission has none to list. */}
                    {mission.outputMode === 'tasks' || mission.outputMode === 'both' ? (
                        <MissionTasksOnWorksPanel missionId={mission.id} />
                    ) : null}

                    {/* ── Ideas ────────────────────────────────────────── */}
                    <section className={sectionCard}>
                        <SectionHeader
                            icon={Lightbulb}
                            title={t('sections.ideas')}
                            count={ideas.length}
                        />
                        {ideas.length === 0 ? (
                            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                                {t('ideas.empty')}
                            </p>
                        ) : (
                            // Breakpoints are one step wider than the old
                            // full-bleed grid: the cards now live in a 8/12
                            // column, so the same @lg/@3xl steps would have
                            // packed 3 cards into ~2 cards' worth of width.
                            <div className="grid grid-cols-1 gap-4 @3xl/main:grid-cols-2 @6xl/main:grid-cols-3">
                                {ideas.map((i) => (
                                    <IdeaCard key={i.id} proposal={i} />
                                ))}
                            </div>
                        )}
                    </section>

                    {/* ── Related Works ────────────────────────────────── */}
                    <section className={sectionCard}>
                        <SectionHeader
                            icon={GitFork}
                            title={t('sections.relatedWorks')}
                            count={acceptedWorkLinks.length}
                        />
                        {acceptedWorkLinks.length === 0 ? (
                            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                                {t('works.empty')}
                            </p>
                        ) : (
                            <ul className="space-y-2">
                                {acceptedWorkLinks.map((w) => (
                                    <li key={w.workId}>
                                        <Link
                                            href={ROUTES.DASHBOARD_WORK(w.workId)}
                                            className="flex items-center gap-3 p-3 rounded-lg border border-border/60 dark:border-border-dark/60 hover:border-border dark:hover:border-border-dark bg-surface/30 dark:bg-surface-dark/30 hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark transition-colors group"
                                        >
                                            <span
                                                dir="auto"
                                                className="text-sm font-medium text-text dark:text-text-dark group-hover:text-primary transition-colors truncate flex-1"
                                            >
                                                {w.ideaTitle}
                                            </span>
                                            <ArrowRight className="w-3.5 h-3.5 text-text-muted shrink-0 rtl:rotate-180" />
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>

                    {/* ── Inherited Works (cloned missions only) ───────── */}
                    {mission.sourceMissionId && (
                        <section className={sectionCard}>
                            <SectionHeader
                                icon={GitFork}
                                title={t('sections.inheritedWorks')}
                                count={inheritedWorkLinks.length}
                            />
                            {sourceMission && (
                                <p className="text-xs text-text-muted dark:text-text-muted-dark -mt-2 mb-4">
                                    {t('inherited.fromSource')}{' '}
                                    <Link
                                        href={ROUTES.DASHBOARD_MISSION(sourceMission.id)}
                                        className="text-primary hover:underline"
                                    >
                                        {sourceMission.title}
                                    </Link>
                                </p>
                            )}
                            {inheritedWorkLinks.length === 0 ? (
                                <p className="text-xs text-text-muted dark:text-text-muted-dark">
                                    {t('inherited.empty')}
                                </p>
                            ) : (
                                <ul className="space-y-2">
                                    {inheritedWorkLinks.map((w) => (
                                        <li key={w.workId}>
                                            <Link
                                                href={ROUTES.DASHBOARD_WORK(w.workId)}
                                                className="flex items-center gap-3 p-3 rounded-lg border border-border/60 dark:border-border-dark/60 hover:border-border dark:hover:border-border-dark bg-surface/30 dark:bg-surface-dark/30 hover:bg-surface-secondary dark:hover:bg-surface-secondary-dark transition-colors group"
                                            >
                                                <span
                                                    dir="auto"
                                                    className="text-sm font-medium text-text dark:text-text-dark group-hover:text-primary transition-colors truncate flex-1"
                                                >
                                                    {w.ideaTitle}
                                                </span>
                                                <ArrowRight className="w-3.5 h-3.5 text-text-muted shrink-0 rtl:rotate-180" />
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                    )}

                    {/* ── Attachments ──────────────────────────────────── */}
                    <EntityAttachmentsSection
                        initial={attachments}
                        onAttach={(uploadId, filename) =>
                            attachUploadToMissionAction(mission.id, uploadId, filename)
                        }
                        onDetach={(attachmentId) =>
                            detachMissionAttachmentAction(mission.id, attachmentId)
                        }
                        agentHint="mission"
                        testId="mission-attachments"
                    />
                </div>

                {/* ── Context rail ─────────────────────────────────────── */}
                <aside className="min-w-0 space-y-5 @5xl/main:col-span-4">
                    {/* ── Output (APW-08 T36, FR-51…FR-53) ─────────────── */}
                    <MissionOutputCard
                        mission={mission}
                        hasTaskWork={taskOutputWorks.hasTaskWork}
                        isolationOffWorks={taskOutputWorks.isolationOffWorks}
                        onMissionChange={setMission}
                    />
                    {/* Record visibility (EW-P1-3): who else can see this Mission. */}
                    <section className={sectionCard} data-testid="mission-visibility">
                        <RecordVisibilityPanel aggregate="mission" id={mission.id} />
                    </section>
                    {/* ── Team and agents: who works on this Mission ───── */}
                    <MissionTeamPanel missionId={mission.id} />
                    {/* ── Spend ────────────────────────────────────────── */}
                    <section className={sectionCard}>
                        <SectionHeader icon={BarChart3} title={t('sections.spend')} />
                        {budget && <BudgetSummaryCard summary={budget} />}
                        {!budget && canEdit && (
                            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                                {t('spendHistory.monthUnavailable')}
                            </p>
                        )}
                        {!budget && !canEdit && (
                            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                                {t('spendHistory.ownerOnly')}
                            </p>
                        )}
                        {canEdit && (
                            <MissionSpendHistory
                                missionId={mission.id}
                                currentSpendCents={budget?.currentSpendCents}
                            />
                        )}
                    </section>

                    {/* ── Live runs ────────────────────────────────────── */}
                    <MissionLiveRunsPanel
                        missionId={mission.id}
                        isOwner={canEdit}
                        version={activityVersion}
                    />

                    {/* ── Activity ─────────────────────────────────────── */}
                    <MissionActivityPanel
                        missionId={mission.id}
                        isOwner={canEdit}
                        isScheduled={isScheduled}
                        version={activityVersion}
                    />

                    {/* ── Guardrails ───────────────────────────────────── */}
                    <MissionGuardrailsCard
                        mission={mission}
                        canEdit={canEdit}
                        onMissionChange={setMission}
                    />

                    {/* ── Settings ─────────────────────────────────────── */}
                    <section className={sectionCard}>
                        <SectionHeader icon={SettingsIcon} title={t('sections.settings')} />
                        <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
                            {/* Toggles — flex row above the inputs */}
                            <div className="flex items-center gap-2.5 flex-wrap">
                                <Checkbox
                                    label={t('fields.autoBuildWorks')}
                                    checked={autoBuildDraft}
                                    onChange={(e) => setAutoBuildDraft(e.target.checked)}
                                />
                                <Checkbox
                                    label={t('fields.capInherit')}
                                    checked={capInherit}
                                    onChange={(e) => setCapInherit(e.target.checked)}
                                />
                            </div>

                            {/* Inputs below */}
                            <div className="grid gap-4">
                                <MissionScheduleFields
                                    mission={mission}
                                    type={typeDraft}
                                    onTypeChange={setTypeDraft}
                                    schedule={scheduleDraft}
                                    onScheduleChange={setScheduleDraft}
                                    canEdit={canEdit}
                                    isScheduleMissing={scheduleAsked && isScheduleEmpty}
                                />
                                {!capInherit && (
                                    <NumberInput
                                        label={t('fields.outstandingCap')}
                                        value={capValue}
                                        min={-1}
                                        max={1000}
                                        isWhole
                                        onChange={setCapValue}
                                    />
                                )}
                            </div>
                        </fieldset>
                        {canEdit && (
                            <div className="mt-5 pt-4 border-t border-border/60 dark:border-border-dark/60">
                                <button
                                    onClick={saveSettings}
                                    disabled={pendingSettings}
                                    className={btn}
                                >
                                    {t('actions.saveSettings')}
                                </button>
                            </div>
                        )}
                    </section>
                </aside>
            </div>

            {/* ── Edit modal (title + Markdown description) ──────────────── */}
            {canEdit && (
                <MissionEditDialog
                    mission={mission}
                    open={editOpen}
                    onOpenChange={setEditOpen}
                    onSaved={setMission}
                />
            )}

            {/* ── Clone modal ──────────────────────────────────────────────── */}
            <Dialog open={cloneOpen} onOpenChange={setCloneOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t('clone.title')}</DialogTitle>
                    </DialogHeader>
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                        {t('clone.description')}
                    </p>
                    <label className="block mt-3 space-y-1.5">
                        <span className="text-xs text-text-muted dark:text-text-muted-dark">
                            {t('clone.titleLabel')}
                        </span>
                        <Input
                            value={cloneTitleDraft}
                            onChange={(e) => setCloneTitleDraft(e.target.value)}
                            placeholder={copyTitle}
                            maxLength={MISSION_TITLE_MAX_LENGTH}
                        />
                    </label>
                    <DialogFooter>
                        <button
                            type="button"
                            onClick={() => setCloneOpen(false)}
                            disabled={pendingClone}
                            className={btn}
                        >
                            {t('clone.cancel')}
                        </button>
                        <button
                            type="button"
                            onClick={handleClone}
                            disabled={pendingClone}
                            className={btn}
                        >
                            <GitFork className="w-3.5 h-3.5" />
                            {t('clone.confirm')}
                        </button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* ── Delete modal (mirrors the Task detail delete dialog) ─────── */}
            <Dialog
                open={deleteOpen}
                onOpenChange={(next) => (next ? setDeleteOpen(true) : closeDelete())}
            >
                <DialogContent className="max-w-md">
                    <DialogClose onClose={closeDelete} />
                    <DialogHeader className="mb-0">
                        <div className="flex items-center gap-3 mb-1">
                            <span className="flex items-center justify-center size-9 rounded-full bg-red-100 dark:bg-red-950/50 shrink-0">
                                <TriangleAlertIcon className="size-4 text-red-600 dark:text-red-400" />
                            </span>
                            <DialogTitle className="text-base font-semibold text-text dark:text-text-dark">
                                {t('deleteDialog.title')}
                            </DialogTitle>
                        </div>
                        <DialogDescription>
                            {t('deleteDialog.body', { title: mission.title })}
                        </DialogDescription>
                    </DialogHeader>

                    {deleteError && (
                        <p
                            role="alert"
                            data-testid="mission-delete-error"
                            className="mt-4 text-xs text-danger"
                        >
                            {deleteError}
                        </p>
                    )}

                    <DialogFooter>
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            data-testid="mission-delete-cancel"
                            disabled={pendingDelete}
                            onClick={closeDelete}
                        >
                            {t('deleteDialog.cancel')}
                        </Button>
                        <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            data-testid="mission-delete-confirm"
                            loading={pendingDelete}
                            onClick={handleDelete}
                        >
                            {pendingDelete ? t('deleteDialog.deleting') : t('deleteDialog.confirm')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* ── Complete modal (PR-3 — optional outcome verdict) ─────────── */}
            <Dialog open={completeOpen} onOpenChange={handleCompleteOpenChange}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t('completeDialog.title')}</DialogTitle>
                    </DialogHeader>
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                        {t('completeDialog.description')}
                    </p>
                    <label className="block mt-3 space-y-1.5">
                        <span className="text-xs text-text-muted dark:text-text-muted-dark">
                            {t('completeDialog.outcomeLabel')}
                        </span>
                        <Select
                            value={outcomeDraft}
                            onValueChange={(v) => setOutcomeDraft(v as '' | MissionOutcome)}
                            data-testid="mission-complete-outcome-select"
                        >
                            <option value="">{t('completeDialog.noVerdict')}</option>
                            {MISSION_OUTCOMES.map((o) => (
                                <option key={o} value={o}>
                                    {t(`outcomes.${o}`)}
                                </option>
                            ))}
                        </Select>
                    </label>
                    <DialogFooter>
                        <button
                            type="button"
                            onClick={() => handleCompleteOpenChange(false)}
                            disabled={pendingLifecycle}
                            className={btn}
                        >
                            {t('completeDialog.cancel')}
                        </button>
                        <button
                            type="button"
                            onClick={handleComplete}
                            disabled={pendingLifecycle}
                            className={btn}
                            data-testid="mission-complete-confirm"
                        >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {t('completeDialog.confirm')}
                        </button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
