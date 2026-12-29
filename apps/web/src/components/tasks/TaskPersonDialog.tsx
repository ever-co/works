'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Bot, Loader2, Plus, Search, User } from 'lucide-react';
import {
    addTaskPersonAction,
    listPeopleToAddAction,
    type PeopleToAddResult,
} from '@/app/actions/task-people';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import type { TaskPerson, TaskPersonToAdd, TaskRole } from '@/lib/api/task-people.shared';
import { cn } from '@/lib/utils/cn';

const NOTE = 'py-8 text-center text-xs text-text-muted dark:text-text-muted-dark';

/** The same person and Agent can never share a key, whatever their ids are. */
const keyOf = (type: string, id: string) => `${type}:${id}`;

function matches(person: TaskPersonToAdd, search: string): boolean {
    const wanted = search.trim().toLocaleLowerCase();
    const names = [person.name, person.username, person.detail];
    return names.some((name) => name?.toLocaleLowerCase().includes(wanted));
}

/** What the role means here. A Task that needs no approval does not wait for its approvers. */
function hintOf(role: TaskRole, approvalRequired: boolean): TaskRole {
    if (role === 'approvers' && !approvalRequired) return 'reviewers';
    return role;
}

/** What an Agent does in the role. An assignee needs no words: it starts to work. */
const AGENT_HINT_KEYS = {
    assignees: null,
    reviewers: 'hints.agentReviewers',
    approvers: 'hints.agentApprovers',
} as const satisfies Record<TaskRole, string | null>;

/** Pick a person or an Agent for one role. Rendered while it is open, so it always starts afresh. */
export function TaskPersonDialog({
    taskId,
    organizationId,
    role,
    approvalRequired,
    present,
    onClose,
    onAdded,
}: {
    taskId: string;
    organizationId: string | null;
    role: TaskRole;
    approvalRequired: boolean;
    present: readonly TaskPerson[];
    onClose: () => void;
    onAdded: () => void;
}) {
    const t = useTranslations('dashboard.tasksPage.people');
    const [search, setSearch] = useState('');
    /** `null` until the first answer is here. */
    const [found, setFound] = useState<PeopleToAddResult | null>(null);
    const [adding, setAdding] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);

    const read = useCallback(
        () => listPeopleToAddAction(organizationId).catch((): PeopleToAddResult => ({ ok: false })),
        [organizationId],
    );
    useEffect(() => {
        let current = true;
        void read().then((answer) => {
            if (current) setFound(answer);
        });
        return () => {
            current = false;
        };
    }, [read]);

    const readAgain = async () => {
        setFound(null);
        setFound(await read());
    };

    const close = () => {
        if (!adding) onClose();
    };

    const add = async (person: TaskPersonToAdd) => {
        setAdding(keyOf(person.type, person.id));
        setFailed(false);
        const result = await addTaskPersonAction(taskId, role, person.type, person.id).catch(
            () => ({ ok: false }),
        );
        setAdding(null);
        if (!result.ok) {
            setFailed(true);
            return;
        }
        onClose();
        onAdded();
    };

    const agentHint = AGENT_HINT_KEYS[role];
    const taken = new Set(present.map((person) => keyOf(person.type, person.actorId)));
    const people = found?.ok
        ? found.people.filter((person) => !taken.has(keyOf(person.type, person.id)))
        : [];

    return (
        <Dialog open onOpenChange={close}>
            <DialogContent className="max-w-md p-5">
                <DialogClose onClose={close} />
                <DialogHeader className="mb-3">
                    <DialogTitle className="text-sm font-semibold text-text dark:text-text-dark">
                        {t(`add.${role}`)}
                    </DialogTitle>
                    <DialogDescription className="text-xs">
                        {t(`hints.${hintOf(role, approvalRequired)}`)}
                    </DialogDescription>
                    {agentHint && (
                        <p className="mt-1 text-xs text-text-secondary dark:text-text-secondary-dark">
                            {t(agentHint)}
                        </p>
                    )}
                </DialogHeader>

                <div className="relative">
                    <Search
                        className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted dark:text-text-muted-dark"
                        aria-hidden
                    />
                    <input
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder={t('dialog.search')}
                        aria-label={t('dialog.search')}
                        className="h-8 w-full rounded-lg border border-border dark:border-border-dark bg-transparent ps-8 pe-2 text-sm text-text dark:text-text-dark placeholder:text-text-muted dark:placeholder:text-text-muted-dark outline-none focus-visible:border-border-hover dark:focus-visible:border-border-hover-dark"
                    />
                </div>

                <div className="mt-3 max-h-72 overflow-y-auto">
                    {!found && (
                        <p className={NOTE} role="status">
                            <Loader2 className="me-2 inline h-3.5 w-3.5 animate-spin" aria-hidden />
                            {t('dialog.loading')}
                        </p>
                    )}
                    {found && !found.ok && (
                        <div className="py-6 text-center">
                            <p className="mb-3 text-xs text-danger" role="alert">
                                {t('dialog.loadFailed')}
                            </p>
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => void readAgain()}
                            >
                                {t('retry')}
                            </Button>
                        </div>
                    )}
                    {found?.ok && (
                        <PeopleToAdd
                            people={people.filter((person) => matches(person, search))}
                            empty={people.length === 0 ? t('dialog.none') : t('dialog.noMatch')}
                            adding={adding}
                            onPick={(person) => void add(person)}
                        />
                    )}
                </div>

                {failed && (
                    <p className="mt-3 text-xs text-danger" role="alert">
                        {t('addFailed')}
                    </p>
                )}
                <div className="mt-4 flex justify-end">
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={adding !== null}
                        onClick={close}
                    >
                        {t('dialog.cancel')}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}

function PeopleToAdd({
    people,
    empty,
    adding,
    onPick,
}: {
    people: readonly TaskPersonToAdd[];
    empty: string;
    adding: string | null;
    onPick: (person: TaskPersonToAdd) => void;
}) {
    if (people.length === 0) return <p className={NOTE}>{empty}</p>;
    return (
        <ul className="space-y-1.5">
            {people.map((person) => {
                const key = keyOf(person.type, person.id);
                const Icon = person.type === 'agent' ? Bot : User;
                const isAdding = adding === key;
                const PickIcon = isAdding ? Loader2 : Plus;
                return (
                    <li key={key}>
                        <button
                            type="button"
                            disabled={adding !== null}
                            onClick={() => onPick(person)}
                            className="flex w-full items-center gap-2 rounded-lg border border-border dark:border-border-dark px-2.5 py-2 text-start transition-colors outline-none hover:bg-surface-hover dark:hover:bg-surface-hover-dark focus-visible:border-border-hover dark:focus-visible:border-border-hover-dark disabled:opacity-50"
                        >
                            <Icon className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden />
                            <span className="min-w-0 flex-1">
                                <span
                                    dir="auto"
                                    className="block truncate text-sm text-text dark:text-text-dark"
                                >
                                    {person.name}
                                </span>
                                {person.detail && (
                                    <span
                                        dir="auto"
                                        className="block truncate text-[11px] text-text-muted dark:text-text-muted-dark"
                                    >
                                        {person.detail}
                                    </span>
                                )}
                            </span>
                            <PickIcon
                                className={cn(
                                    'h-3.5 w-3.5 shrink-0 text-text-muted',
                                    isAdding && 'animate-spin',
                                )}
                                aria-hidden
                            />
                        </button>
                    </li>
                );
            })}
        </ul>
    );
}
