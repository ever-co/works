'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Bot, Loader2, Plus, User, X } from 'lucide-react';
import {
    decideTaskApprovalAction,
    removeTaskPersonAction,
    retryAgentReviewAction,
    type TaskPeopleResult,
} from '@/app/actions/task-people';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';
import type {
    TaskAgentLastReview,
    TaskApprovalDecision,
    TaskApprovingPerson,
    TaskPeople,
    TaskPerson,
    TaskReviewingPerson,
    TaskRole,
} from '@/lib/api/task-people.shared';
import { taskRefusalText } from '@/lib/tasks/task-refusal-text.shared';
import { useDateTimeText } from '@/components/ui/show-datetime';
import { cn } from '@/lib/utils/cn';
import { TaskAgentReview } from './TaskAgentReview';
import { TaskOwnReview } from './TaskOwnReview';
import { TaskPersonDialog } from './TaskPersonDialog';

const ROLES: readonly TaskRole[] = ['assignees', 'reviewers', 'approvers'];

const CARD =
    'rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5';
const TITLE = 'mb-4 text-xs font-semibold uppercase tracking-wide text-text-muted';

type PersonState = TaskReviewingPerson['state'] | TaskApprovingPerson['state'];
type AnyPerson = TaskPerson | TaskReviewingPerson | TaskApprovingPerson;

const STATE_TONES: Record<PersonState, string> = {
    pending: 'bg-warning/10 text-warning',
    approved: 'bg-success/10 text-success',
    rejected: 'bg-danger/10 text-danger',
    'requested-changes': 'bg-danger/10 text-danger',
};

const STATE_KEYS = {
    pending: 'states.waiting',
    approved: 'states.approved',
    rejected: 'states.rejected',
    'requested-changes': 'states.changesRequested',
} as const satisfies Record<PersonState, string>;

/** What a person asked to approve reads above the buttons, by the answer they gave. */
const OWN_ANSWER_KEYS = {
    pending: 'approval.waiting',
    approved: 'approval.approved',
    rejected: 'approval.rejected',
} as const satisfies Record<TaskApprovingPerson['state'], string>;

/**
 * A reviewer who has not answered shows no state, except a person while the Task is in review:
 * only then does it wait for them.
 */
function stateToShow(role: TaskRole, person: AnyPerson, inReview: boolean): PersonState | null {
    if (!('state' in person)) return null;
    const isAwaited = role === 'approvers' || (inReview && person.type === 'user');
    if (person.state === 'pending' && !isAwaited) return null;
    return person.state;
}

/** When a reviewer answered, and what they want changed. */
function reviewOf(person: AnyPerson): { answeredAt: string | null; feedback: string | null } {
    const answeredAt = 'decidedAt' in person ? person.decidedAt : null;
    const feedback = 'feedback' in person ? person.feedback : null;
    return { answeredAt: answeredAt ?? null, feedback: feedback ?? null };
}

/**
 * The review by an Agent the Task waits for. An answered one says it in the Agent's state, unless
 * that answer is about an older commit and no review of the newest one was started.
 */
function awaitedAgentReview(person: AnyPerson, inReview: boolean): TaskAgentLastReview | null {
    const review = 'lastReview' in person ? person.lastReview : null;
    if (!inReview || !review || !('state' in person)) return null;
    const wasNeverStarted = review.status === 'not-run' && review.at === null;
    const isAwaited = person.state === 'pending' || wasNeverStarted;
    return isAwaited ? review : null;
}

/** A Task starts its assignees and asks its approvers. Nothing starts an Agent asked to review. */
function isNeverStarted(role: TaskRole, person: AnyPerson): boolean {
    const isAgentReviewer = role === 'reviewers' && person.type === 'agent';
    return isAgentReviewer && 'state' in person && person.state === 'pending';
}

export function TaskPeopleLoading() {
    const t = useTranslations('dashboard.tasksPage.people');
    return (
        <section className={CARD} aria-busy="true">
            <h2 className={TITLE}>{t('section')}</h2>
            <p className="flex items-center gap-2 text-xs text-text-muted" role="status">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                {t('loading')}
            </p>
        </section>
    );
}

/**
 * Who works on, reviews and approves a Task (task-tracking spec FR-21), and the place where a
 * person asked for their approval gives it. `people: null` = the read failed.
 */
export function TaskPeoplePanel({
    taskId,
    organizationId,
    inReview,
    meId,
    canChange,
    approvalRequired,
    people,
}: {
    taskId: string;
    organizationId: string | null;
    inReview: boolean;
    meId: string | null;
    canChange: boolean;
    /** The Task cannot move to Done before every approver approved it. */
    approvalRequired: boolean;
    people: TaskPeople | null;
}) {
    const t = useTranslations('dashboard.tasksPage.people');
    const tRefusal = useTranslations('dashboard.tasksPage.refusal');
    const router = useRouter();
    const [reloading, startReload] = useTransition();
    /** The entry being removed, or the answer being sent. */
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [addingTo, setAddingTo] = useState<TaskRole | null>(null);

    const reload = () => startReload(() => router.refresh());

    const change = async (what: string, send: () => Promise<TaskPeopleResult>) => {
        setBusy(what);
        setError(null);
        const result = await send().catch((): TaskPeopleResult => ({ ok: false }));
        setBusy(null);
        if (result.ok) {
            reload();
            return;
        }
        setError(taskRefusalText({ code: result.code }, tRefusal, t('failed')));
    };
    const remove = (role: TaskRole, person: TaskPerson) =>
        void change(person.id, () => removeTaskPersonAction(taskId, role, person.id));
    const decide = (decision: TaskApprovalDecision) =>
        void change(decision, () => decideTaskApprovalAction(taskId, decision));
    const askAgain = (review: TaskAgentLastReview) =>
        void change(review.id, () => retryAgentReviewAction(taskId, review.id));

    if (!people) {
        return (
            <section className={CARD} data-testid="task-people">
                <h2 className={TITLE}>{t('section')}</h2>
                <p className="mb-3 text-xs text-danger" role="alert">
                    {t('unavailable')}
                </p>
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={reloading}
                    onClick={reload}
                >
                    {t('retry')}
                </Button>
            </section>
        );
    }

    const entriesOf = (role: TaskRole): readonly AnyPerson[] => people[role];
    const isMe = (person: TaskPerson) => person.type === 'user' && person.actorId === meId;
    const ownApproval = people.approvers.find(isMe);
    const ownReview = people.reviewers.find(isMe);
    const locked = busy !== null || reloading;

    return (
        <section className={CARD} data-testid="task-people">
            <h2 className={TITLE}>{t('section')}</h2>

            {inReview && ownApproval && (
                <OwnApproval
                    state={ownApproval.state}
                    busy={busy}
                    locked={locked}
                    onDecide={decide}
                />
            )}

            {inReview && ownReview && (
                <TaskOwnReview
                    taskId={taskId}
                    state={ownReview.state}
                    locked={locked}
                    onAnswered={reload}
                />
            )}

            <div className="space-y-4">
                {ROLES.map((role) => (
                    <div key={role} data-testid={`task-people-${role}`}>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                            <h3 className="text-xs font-medium text-text-secondary dark:text-text-secondary-dark">
                                {t(`roles.${role}`)}
                            </h3>
                            {canChange && (
                                <button
                                    type="button"
                                    disabled={locked}
                                    onClick={() => setAddingTo(role)}
                                    aria-label={t(`add.${role}`)}
                                    title={t(`add.${role}`)}
                                    className="rounded p-1 text-text-muted transition-colors hover:text-primary disabled:opacity-50"
                                >
                                    <Plus className="h-3.5 w-3.5" aria-hidden />
                                </button>
                            )}
                        </div>
                        {entriesOf(role).length === 0 ? (
                            <p className="text-xs text-text-muted">{t('nobody')}</p>
                        ) : (
                            <ul className="space-y-1.5">
                                {entriesOf(role).map((person) => (
                                    <PersonRow
                                        key={person.id}
                                        person={person}
                                        role={role}
                                        state={stateToShow(role, person, inReview)}
                                        agentReview={awaitedAgentReview(person, inReview)}
                                        approvalRequired={approvalRequired}
                                        busy={busy}
                                        isMe={isMe(person)}
                                        removing={busy === person.id}
                                        locked={locked}
                                        onRemove={canChange ? () => remove(role, person) : null}
                                        onAskAgain={canChange ? askAgain : null}
                                    />
                                ))}
                            </ul>
                        )}
                    </div>
                ))}
            </div>

            {error && (
                <p className="mt-3 text-xs text-danger" role="alert">
                    {error}
                </p>
            )}

            {addingTo && (
                <TaskPersonDialog
                    taskId={taskId}
                    organizationId={organizationId}
                    role={addingTo}
                    approvalRequired={approvalRequired}
                    present={people[addingTo]}
                    onClose={() => setAddingTo(null)}
                    onAdded={reload}
                />
            )}
        </section>
    );
}

/** The answer can be changed for as long as the Task is in review. */
function OwnApproval({
    state,
    busy,
    locked,
    onDecide,
}: {
    state: TaskApprovingPerson['state'];
    busy: string | null;
    locked: boolean;
    onDecide: (decision: TaskApprovalDecision) => void;
}) {
    const t = useTranslations('dashboard.tasksPage.people');
    return (
        <div
            className="mb-4 rounded-lg border border-border/60 dark:border-border-dark/60 p-3"
            data-testid="task-own-approval"
        >
            <p className="mb-2 text-xs text-text dark:text-text-dark">
                {t(OWN_ANSWER_KEYS[state])}
            </p>
            <div className="flex flex-wrap gap-2">
                {state !== 'approved' && (
                    <Button
                        type="button"
                        size="sm"
                        disabled={locked}
                        loading={busy === 'approved'}
                        onClick={() => onDecide('approved')}
                    >
                        {t('approval.approve')}
                    </Button>
                )}
                {state !== 'rejected' && (
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={locked}
                        loading={busy === 'rejected'}
                        onClick={() => onDecide('rejected')}
                    >
                        {t('approval.reject')}
                    </Button>
                )}
            </div>
        </div>
    );
}

function PersonRow({
    person,
    role,
    state,
    agentReview,
    approvalRequired,
    isMe,
    busy,
    removing,
    locked,
    onRemove,
    onAskAgain,
}: {
    person: AnyPerson;
    role: TaskRole;
    state: PersonState | null;
    agentReview: TaskAgentLastReview | null;
    approvalRequired: boolean;
    isMe: boolean;
    busy: string | null;
    removing: boolean;
    locked: boolean;
    onRemove: (() => void) | null;
    onAskAgain: ((review: TaskAgentLastReview) => void) | null;
}) {
    const t = useTranslations('dashboard.tasksPage.people');
    const Icon = person.type === 'agent' ? Bot : User;
    const RemoveIcon = removing ? Loader2 : X;
    const name = person.name ?? t('nameless');
    const isContentReviewer = role === 'reviewers' && state === 'approved';

    return (
        <li data-testid="task-person">
            <div className="flex items-center gap-2">
                <Icon className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden />
                <span dir="auto" className="min-w-0 truncate text-xs text-text dark:text-text-dark">
                    {isMe ? t('you', { name }) : name}
                </span>
                <span className="flex-1" />
                {state && (
                    <span
                        className={cn(
                            'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium',
                            STATE_TONES[state],
                        )}
                    >
                        {isContentReviewer ? t('review.looksGood') : t(STATE_KEYS[state])}
                    </span>
                )}
                {onRemove && (
                    <button
                        type="button"
                        disabled={locked}
                        onClick={onRemove}
                        aria-label={t('remove', { name })}
                        title={t('remove', { name })}
                        className="shrink-0 rounded p-1 text-text-muted transition-colors hover:text-danger disabled:opacity-50"
                    >
                        <RemoveIcon
                            className={cn('h-3.5 w-3.5', removing && 'animate-spin')}
                            aria-hidden
                        />
                    </button>
                )}
            </div>
            {role === 'reviewers' && <ReviewAnswer person={person} />}
            {isNeverStarted(role, person) && (
                <p className="ms-5.5 mt-0.5 text-[11px] text-text-muted">
                    {t('agentReview.reviewerNotStarted')}
                </p>
            )}
            {agentReview && (
                <TaskAgentReview
                    review={agentReview}
                    approvalRequired={approvalRequired}
                    sending={busy === agentReview.id}
                    locked={locked}
                    onAskAgain={onAskAgain && (() => onAskAgain(agentReview))}
                />
            )}
        </li>
    );
}

/** When a reviewer answered, and below it what they asked to change. */
function ReviewAnswer({ person }: { person: AnyPerson }) {
    const dateTimeText = useDateTimeText();
    const { answeredAt, feedback } = reviewOf(person);
    if (!answeredAt) return null;

    return (
        <div className="ms-5.5 mt-0.5 space-y-1 text-[11px] text-text-muted">
            <time dateTime={answeredAt}>{dateTimeText(answeredAt)}</time>
            {feedback && (
                <div className="border-s-2 border-border/60 ps-2 dark:border-border-dark/60">
                    <p
                        dir="auto"
                        data-testid="task-reviewer-feedback"
                        className="max-h-40 overflow-y-auto whitespace-pre-wrap wrap-break-word text-xs text-text-secondary dark:text-text-secondary-dark"
                    >
                        {feedback}
                    </p>
                </div>
            )}
        </div>
    );
}
