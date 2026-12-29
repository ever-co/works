'use client';

import { useState, useTransition, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ArchiveRestore, Pause, Play } from 'lucide-react';
import { toast } from 'sonner';
import type { AgentIdentityDto } from '@ever-works/contracts';
import {
    pauseAgentWithNoteAction,
    resumeAgentAction,
    unarchiveAgentAction,
} from '@/app/actions/agents';
import { Button } from '@/components/ui/button';
import { useRelativeTimeText } from '@/components/ui/show-datetime';
import { useRouter } from '@/i18n/navigation';
import { useAgentIdentityPolling } from '@/lib/hooks/use-agent-identity-polling';
import type { AgentStatus } from '@/lib/api/agents.shared';
import { AgentHeldWorkPanel } from './AgentHeldWorkPanel';
import { AgentLifecycleBadge } from './AgentLifecycleBadge';
import { AgentPauseDialog } from './AgentPauseDialog';
import { AgentStatusDot } from './AgentStatusDot';
import { canPauseAgent, canResumeAgent } from './agent-status-actions';
import { isAgentStopped } from './agent-status-reason.shared';

interface Props {
    /** Read on the server, so the first paint already states the reason. */
    initial: AgentIdentityDto;
    avatar: ReactNode;
    /** Beside the lifecycle button: "Message <agent>". */
    actions?: ReactNode;
    /** Below the status: scope, model, slug, "Watch computer". */
    children?: ReactNode;
}

/**
 * Who the Agent is, what it is doing, and when it is not working, why and what
 * to do about it. One read paints it; the same read keeps it true every few
 * seconds while the tab is visible.
 */
export function AgentIdentityCard({ initial, avatar, actions, children }: Props) {
    const t = useTranslations('dashboard.agentsPage.identity');
    const tStatus = useTranslations('dashboard.agentsPage.status');
    const tOverview = useTranslations('dashboard.agentsPage.overview');
    const tToast = useTranslations('dashboard.agentsPage.settings.toast');
    const tArchived = useTranslations('dashboard.agentsPage.archived');
    const router = useRouter();
    const relativeTimeText = useRelativeTimeText();
    const { identity, staleSince, refresh } = useAgentIdentityPolling(initial);
    const [isPauseOpen, setIsPauseOpen] = useState(false);
    const [isChanging, startChanging] = useTransition();

    const { agent, status } = identity;
    // Nobody stopped it, so there is nothing to resume: a cap or a refused key fails its runs.
    const isBlockedWhileActive = agent.status === 'active' && isAgentStopped(status);
    const isStopped = isAgentStopped(status) && !isBlockedWhileActive;
    const isFinishing = isStopped && status.inFlightCount > 0;
    // A resume starts a limited number of runs: what it left behind waits for the next one.
    const canHoldWork = isStopped || canPauseAgent(agent.status as AgentStatus);

    const showChange = () => {
        void refresh();
        router.refresh();
    };

    const resume = () => {
        startChanging(async () => {
            try {
                const { releasedCount = 0 } = await resumeAgentAction(agent.id);
                const message =
                    releasedCount > 0
                        ? t('resumed', { count: releasedCount })
                        : tToast('activated');
                toast.success(message);
                showChange();
            } catch {
                toast.error(t('changeFailed'));
            }
        });
    };

    const restore = () => {
        startChanging(async () => {
            try {
                await unarchiveAgentAction(agent.id);
                toast.success(tArchived('unarchiveSuccess', { name: agent.name }));
                showChange();
            } catch {
                toast.error(t('changeFailed'));
            }
        });
    };

    const stopInFlight = () => {
        startChanging(async () => {
            const result = await pauseAgentWithNoteAction(agent.id, { stopInFlight: true }).catch(
                () => null,
            );
            if (!result?.ok) {
                toast.error(t('stopFailed'));
                return;
            }
            toast.success(t('stopRequested'));
            void refresh();
        });
    };

    return (
        <>
            <section
                className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5"
                data-testid="agent-identity-card"
            >
                <div className="flex items-start gap-4">
                    {avatar}
                    <div className="min-w-0 flex-1">
                        {/* On a phone the buttons go below the name and the title, never between them. */}
                        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
                            <div className="min-w-0 flex-1 basis-60">
                                <div className="flex flex-wrap items-center gap-2">
                                    <h2
                                        dir="auto"
                                        className="text-lg font-semibold text-text dark:text-text-dark truncate"
                                    >
                                        {agent.name}
                                    </h2>
                                    {isBlockedWhileActive ? null : (
                                        <AgentLifecycleBadge status={agent.status as AgentStatus} />
                                    )}
                                </div>
                                <p
                                    dir="auto"
                                    className="mt-0.5 text-sm break-words text-text-muted dark:text-text-muted-dark sm:truncate"
                                >
                                    {agent.title ?? tOverview('noTitle')}
                                </p>
                            </div>
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                                {actions}
                                <LifecycleButton
                                    status={agent.status as AgentStatus}
                                    isChanging={isChanging}
                                    onPause={() => setIsPauseOpen(true)}
                                    onResume={resume}
                                    onRestore={restore}
                                />
                            </div>
                        </div>
                        <div className="mt-3">
                            <AgentStatusDot status={status} />
                        </div>
                        {isFinishing ? (
                            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-text-secondary dark:text-text-secondary-dark">
                                <span>{t('stillFinishing', { count: status.inFlightCount })}</span>
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={stopInFlight}
                                    loading={isChanging}
                                    data-testid="agent-stop-in-flight"
                                >
                                    {t('stopItNow')}
                                </Button>
                            </div>
                        ) : null}
                        {staleSince !== null ? (
                            <p className="mt-2 text-xs text-text-muted dark:text-text-muted-dark">
                                {tStatus('lastChecked', { time: relativeTimeText(staleSince) })}
                            </p>
                        ) : null}
                        {children}
                    </div>
                </div>

                <dl className="mt-4 space-y-2 border-t border-border/60 dark:border-border-dark/60 pt-4 text-xs">
                    <IdentityRow label={t('workingOn')}>
                        <WorkingOn identity={identity} />
                    </IdentityRow>
                    {/* The API answers `null` both for "no notes" and for "notes are not connected". */}
                    {identity.notesPreview ? (
                        <IdentityRow label={t('notes')}>{identity.notesPreview}</IdentityRow>
                    ) : null}
                    <IdentityRow label={t('personality')}>
                        {identity.personalityPreview ?? t('noPersonality')}
                    </IdentityRow>
                    <IdentityRow label={t('level')}>
                        {identity.level.value ?? t('noLevel')}
                    </IdentityRow>
                </dl>

                {canHoldWork && status.heldCount > 0 ? (
                    <AgentHeldWorkPanel
                        agent={agent}
                        heldCount={status.heldCount}
                        isStopped={isStopped}
                        onResume={resume}
                        isResuming={isChanging}
                    />
                ) : null}
            </section>
            <AgentPauseDialog
                agent={agent}
                inFlightCount={status.inFlightCount}
                open={isPauseOpen}
                onOpenChange={setIsPauseOpen}
                onPaused={showChange}
            />
        </>
    );
}

/** Outlined like the "Message <agent>" button it stands beside. */
const LIFECYCLE_BUTTON_CLASS =
    'border border-border dark:border-white/15 text-text-secondary dark:text-text-secondary-dark';

function LifecycleButton({
    status,
    isChanging,
    onPause,
    onResume,
    onRestore,
}: {
    status: AgentStatus;
    isChanging: boolean;
    onPause: () => void;
    onResume: () => void;
    onRestore: () => void;
}) {
    const t = useTranslations('dashboard.agentsPage.settings.identity');
    const tArchived = useTranslations('dashboard.agentsPage.archived');

    if (canPauseAgent(status)) {
        return (
            <Button
                variant="ghost"
                size="sm"
                className={LIFECYCLE_BUTTON_CLASS}
                onClick={onPause}
                data-testid="agent-card-pause"
            >
                <Pause className="h-3.5 w-3.5" aria-hidden />
                {t('pause')}
            </Button>
        );
    }
    if (canResumeAgent(status)) {
        return (
            <Button
                variant="ghost"
                size="sm"
                className={LIFECYCLE_BUTTON_CLASS}
                onClick={onResume}
                loading={isChanging}
                data-testid="agent-card-resume"
            >
                <Play className="h-3.5 w-3.5" aria-hidden />
                {status === 'draft' ? t('activate') : t('resume')}
            </Button>
        );
    }
    return (
        <Button
            variant="ghost"
            size="sm"
            className={LIFECYCLE_BUTTON_CLASS}
            onClick={onRestore}
            loading={isChanging}
            data-testid="agent-card-restore"
        >
            <ArchiveRestore className="h-3.5 w-3.5" aria-hidden />
            {tArchived('unarchive')}
        </Button>
    );
}

function IdentityRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
            <dt className="w-28 shrink-0 text-text-muted dark:text-text-muted-dark">{label}</dt>
            <dd
                dir="auto"
                className="min-w-0 flex-1 basis-48 whitespace-pre-line break-words text-text dark:text-text-dark"
            >
                {children}
            </dd>
        </div>
    );
}

function WorkingOn({ identity }: { identity: AgentIdentityDto }) {
    const t = useTranslations('dashboard.agentsPage.identity');
    const tStatus = useTranslations('dashboard.agentsPage.status');
    const { status, workingOn } = identity;
    if (workingOn) return workingOn.activity ?? tStatus('workingNow');
    if (isAgentStopped(status) && status.heldCount > 0)
        return t('nothingHeld', { count: status.heldCount });
    return t('nothing');
}
