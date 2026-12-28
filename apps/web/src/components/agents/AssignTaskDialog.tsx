'use client';

import { useEffect, useState, useTransition, type FormEvent } from 'react';
import { Loader2, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
    assignTaskToAgentAction,
    searchOpenTasksAction,
    type AssignedTask,
    type AssignedTaskStart,
    type AssignTaskRefusal,
    type OpenTask,
} from '@/app/actions/agent-tasks';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { useRouter } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';
import type { AssignableAgent } from './AssignTaskButton';

const SEARCH_DELAY_MS = 250;
const TITLE_MAX_LENGTH = 200;
/** The choice that creates a Task. No Task has this id: theirs are UUIDs. */
const NEW_TASK = 'new';

type Results =
    | { kind: 'loading' }
    | { kind: 'failed' }
    | { kind: 'ready'; tasks: OpenTask[]; hasMore: boolean };

interface Outcome {
    task: AssignedTask;
    start: AssignedTaskStart;
}

interface Props {
    agent: AssignableAgent;
    onClose: () => void;
}

export function AssignTaskDialog({ agent, onClose }: Props) {
    const t = useTranslations('dashboard.agentsPage.work');
    const router = useRouter();
    const [outcome, setOutcome] = useState<Outcome | null>(null);

    const showOutcome = (next: Outcome) => {
        setOutcome(next);
        router.refresh();
    };

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-md p-5">
                <DialogClose onClose={onClose} />
                <DialogHeader className="mb-3">
                    <DialogTitle className="text-sm font-semibold text-text dark:text-text-dark">
                        {t('assignTitle', { agent: agent.name })}
                    </DialogTitle>
                    {outcome ? null : (
                        <DialogDescription className="text-xs">
                            {agent.isPaused ? t('assignExplainerPaused') : t('assignExplainer')}
                        </DialogDescription>
                    )}
                </DialogHeader>
                {outcome ? (
                    <AssignedNote agentName={agent.name} outcome={outcome} onClose={onClose} />
                ) : (
                    <AssignTaskForm agent={agent} onAssigned={showOutcome} onClose={onClose} />
                )}
            </DialogContent>
        </Dialog>
    );
}

function AssignedNote({
    agentName,
    outcome,
    onClose,
}: {
    agentName: string;
    outcome: Outcome;
    onClose: () => void;
}) {
    const t = useTranslations('dashboard.agentsPage.work');
    const { task, start } = outcome;
    return (
        <div>
            <p dir="auto" className="break-words text-sm font-medium text-text dark:text-text-dark">
                {task.title}
            </p>
            <p
                role="status"
                className={cn(
                    'mt-1 text-sm',
                    start === 'notStarted'
                        ? 'text-warning'
                        : 'text-text-secondary dark:text-text-secondary-dark',
                )}
            >
                {t(`outcome.${start}`, { agent: agentName })}
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                    {t('close')}
                </Button>
                <Button size="sm" href={ROUTES.DASHBOARD_TASK(task.id)}>
                    {t('openTask')}
                </Button>
            </div>
        </div>
    );
}

function useOpenTasks(search: string): { results: Results; reload: () => void } {
    const [results, setResults] = useState<Results>({ kind: 'loading' });
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let isCurrent = true;
        const load = async () => {
            const answer = await searchOpenTasksAction(search).catch(() => ({
                ok: false as const,
            }));
            if (!isCurrent) return;
            if (!answer.ok) {
                setResults({ kind: 'failed' });
                return;
            }
            setResults({ kind: 'ready', tasks: answer.tasks, hasMore: answer.hasMore });
        };
        const timer = setTimeout(() => void load(), search ? SEARCH_DELAY_MS : 0);
        return () => {
            isCurrent = false;
            clearTimeout(timer);
        };
    }, [search, attempt]);

    const reload = () => {
        setResults({ kind: 'loading' });
        setAttempt((count) => count + 1);
    };
    return { results, reload };
}

function AssignTaskForm({
    agent,
    onAssigned,
    onClose,
}: Props & { onAssigned: (outcome: Outcome) => void }) {
    const t = useTranslations('dashboard.agentsPage.work');
    const [text, setText] = useState('');
    const [choice, setChoice] = useState<string | null>(null);
    const [created, setCreated] = useState<OpenTask | null>(null);
    const [refusal, setRefusal] = useState<AssignTaskRefusal | null>(null);
    const [isAssigning, startAssigning] = useTransition();
    const title = text.trim();
    const { results, reload } = useOpenTasks(title);

    const search = (next: string) => {
        setText(next);
        setChoice(null);
        setCreated(null);
        setRefusal(null);
    };

    const choose = (next: string) => {
        setChoice(next);
        setRefusal(null);
    };

    const assign = (event: FormEvent) => {
        event.preventDefault();
        if (!choice) return;
        setRefusal(null);
        const wanted = choice === NEW_TASK ? { title } : { taskId: choice };
        startAssigning(async () => {
            const result = await assignTaskToAgentAction(agent.id, wanted).catch(() => ({
                ok: false as const,
                reason: 'failed' as const,
                created: undefined,
            }));
            if (result.ok) {
                onAssigned({ task: result.task, start: result.start });
                return;
            }
            setRefusal(result.reason);
            if (result.created) {
                // The Task exists now: trying again must give that one to the Agent.
                setCreated(result.created);
                setChoice(result.created.id);
            }
        });
    };

    const listed = results.kind === 'ready' ? results.tasks : [];
    const isCreatedListed = listed.some((task) => task.id === created?.id);
    const tasks = created && !isCreatedListed ? [created, ...listed] : listed;
    const canCreate = title.length > 0 && !created;

    return (
        <form onSubmit={assign}>
            <div className="relative">
                <Search
                    aria-hidden
                    className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted dark:text-text-muted-dark"
                />
                <input
                    type="search"
                    value={text}
                    maxLength={TITLE_MAX_LENGTH}
                    disabled={isAssigning}
                    onChange={(event) => search(event.target.value)}
                    placeholder={t('search')}
                    aria-label={t('search')}
                    className="h-9 w-full rounded-lg border border-border bg-transparent pe-2 ps-8 text-sm text-text outline-none placeholder:text-text-muted focus-visible:border-primary dark:border-border-dark dark:text-text-dark dark:placeholder:text-text-muted-dark"
                />
            </div>

            <fieldset disabled={isAssigning} className="mt-3 max-h-72 min-w-0 overflow-y-auto">
                <legend className="sr-only">{t('openTasks')}</legend>
                <div className="space-y-1.5">
                    {canCreate ? (
                        <TaskOption
                            isChosen={choice === NEW_TASK}
                            onChoose={() => choose(NEW_TASK)}
                            title={t('newTask', { title })}
                        />
                    ) : null}
                    {tasks.map((task) => (
                        <TaskOption
                            key={task.id}
                            isChosen={choice === task.id}
                            onChoose={() => choose(task.id)}
                            title={task.title}
                            task={task}
                        />
                    ))}
                </div>
                <ResultsNote
                    results={results}
                    isSearching={title.length > 0}
                    hasTasks={tasks.length > 0}
                    onReload={reload}
                />
            </fieldset>

            {refusal ? (
                <p role="alert" className="mt-3 text-xs text-danger">
                    {t(`refusal.${refusal}`)}
                </p>
            ) : null}

            <div className="mt-4 flex justify-end gap-2">
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isAssigning}
                    onClick={onClose}
                >
                    {t('cancel')}
                </Button>
                <Button type="submit" size="sm" disabled={!choice || isAssigning}>
                    {isAssigning ? (
                        <Loader2
                            aria-hidden
                            className="me-1.5 h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                        />
                    ) : null}
                    {agent.isPaused ? t('confirmPaused') : t('confirm')}
                </Button>
            </div>
        </form>
    );
}

function TaskOption({
    isChosen,
    onChoose,
    title,
    task,
}: {
    isChosen: boolean;
    onChoose: () => void;
    title: string;
    task?: OpenTask;
}) {
    const tStatus = useTranslations('dashboard.tasksPage.status');
    return (
        <label
            className={cn(
                'flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-sm',
                'has-focus-visible:outline-2 has-focus-visible:outline-primary',
                isChosen
                    ? 'border-primary bg-primary/5'
                    : 'border-border hover:bg-surface-hover dark:border-border-dark dark:hover:bg-surface-hover-dark',
            )}
        >
            <input
                type="radio"
                name="assign-task-choice"
                checked={isChosen}
                onChange={onChoose}
                className="mt-1 shrink-0 accent-primary outline-none"
            />
            <span className="min-w-0 flex-1">
                <span dir="auto" className="block break-words text-text dark:text-text-dark">
                    {title}
                </span>
                {task ? (
                    <span className="mt-0.5 block text-xs text-text-muted dark:text-text-muted-dark">
                        {`${task.slug} · ${tStatus(task.status)}`}
                    </span>
                ) : null}
            </span>
        </label>
    );
}

function ResultsNote({
    results,
    isSearching,
    hasTasks,
    onReload,
}: {
    results: Results;
    isSearching: boolean;
    hasTasks: boolean;
    onReload: () => void;
}) {
    const t = useTranslations('dashboard.agentsPage.work');
    const noteClass = 'py-4 text-center text-xs text-text-muted dark:text-text-muted-dark';
    if (results.kind === 'loading') return <p className={noteClass}>{t('loading')}</p>;
    if (results.kind === 'failed') {
        return (
            <div
                role="alert"
                className="flex flex-wrap items-center justify-center gap-2 py-4 text-xs text-danger"
            >
                {t('loadFailed')}
                <Button type="button" variant="secondary" size="sm" onClick={onReload}>
                    {t('tryAgain')}
                </Button>
            </div>
        );
    }
    if (results.hasMore) return <p className={noteClass}>{t('moreTasks')}</p>;
    if (hasTasks) return null;
    return <p className={noteClass}>{isSearching ? t('noMatch') : t('noOpenTasks')}</p>;
}
