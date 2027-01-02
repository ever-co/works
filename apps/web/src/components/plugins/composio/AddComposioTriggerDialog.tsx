'use client';

import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { createComposioTrigger, listComposioTriggerTypes } from '@/app/actions/plugins';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { SearchableSelect } from '@/components/ui/searchable-select';
import type {
    ComposioTrigger,
    ComposioTriggerType,
    CreateComposioTriggerInput,
} from '@/lib/api/plugins-capabilities/composio-triggers';
import { ComposioEventSettings } from './ComposioEventSettings';
import { loadTriggerAccounts, type TriggerAccount } from './trigger-accounts';
import { buildTriggerConfig, type TriggerDraft, type TriggerFieldProblem } from './trigger-config';
import { itemsOf, useLoadedList } from './use-loaded-list';

/** The person has one list of accounts, whatever the service. */
const ALL_SERVICES = '';

/** The code of the API for a second trigger on one event. */
const TRIGGER_EXISTS = 'COMPOSIO_TRIGGER_EXISTS';

type Problems = Record<string, TriggerFieldProblem>;

interface Refusal {
    code?: string;
    /** The words of the server, in English. */
    detail?: string;
}

function findAccount(accounts: readonly TriggerAccount[], chosenId: string) {
    const chosen = accounts.find((account) => account.id === chosenId);
    if (chosen) return chosen;
    if (accounts.length === 1) return accounts[0];
    return undefined;
}

function hasTrigger(
    existing: readonly ComposioTrigger[],
    account: TriggerAccount | undefined,
    event: ComposioTriggerType | undefined,
): boolean {
    if (!account || !event) return false;
    const toolkitSlug = account.toolkitSlug.toUpperCase();
    const triggerSlug = event.slug.toUpperCase();
    return existing.some(
        (trigger) => trigger.toolkitSlug === toolkitSlug && trigger.triggerSlug === triggerSlug,
    );
}

function withoutProblem(problems: Problems, name: string): Problems {
    const others = { ...problems };
    delete others[name];
    return others;
}

function LoadingLine({ text }: { text: string }) {
    return (
        <p
            role="status"
            className="flex items-center gap-2 text-sm text-text-muted dark:text-text-muted-dark"
        >
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            {text}
        </p>
    );
}

function LoadFailure({ text, onRetry }: { text: string; onRetry: () => void }) {
    const t = useTranslations('dashboard.plugins.composio.triggers.dialog');
    return (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-danger">
            <span>{text}</span>
            <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
                {t('retry')}
            </Button>
        </div>
    );
}

function RefusalNotice({ refusal }: { refusal: Refusal }) {
    const t = useTranslations('dashboard.plugins.composio.triggers.dialog');
    if (refusal.code === TRIGGER_EXISTS) {
        return (
            <p role="alert" className="text-sm text-danger">
                {t('alreadyAdded')}
            </p>
        );
    }
    return (
        <div role="alert" className="space-y-1 text-sm text-danger">
            <p>{t('refused')}</p>
            {refusal.detail && (
                <p dir="auto" className="text-xs">
                    {refusal.detail}
                </p>
            )}
        </div>
    );
}

const WRONG_FIELD = '[data-problem] :is(input, textarea, button)';

interface AddComposioTriggerDialogProps {
    existing: readonly ComposioTrigger[];
    onAdded: (trigger: ComposioTrigger) => void;
    onClose: () => void;
    /** Leads to the place where an account is connected. */
    onConnectAccount: () => void;
}

export function AddComposioTriggerDialog({
    existing,
    onAdded,
    onClose,
    onConnectAccount,
}: AddComposioTriggerDialogProps) {
    const t = useTranslations('dashboard.plugins.composio.triggers.dialog');
    const [accountId, setAccountId] = useState('');
    const [eventSlug, setEventSlug] = useState('');
    const [draft, setDraft] = useState<TriggerDraft>({});
    const [problems, setProblems] = useState<Problems>({});
    const [refusal, setRefusal] = useState<Refusal | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [failedTries, setFailedTries] = useState(0);
    const form = useRef<HTMLFormElement>(null);

    // The field can be far above the button on a phone, and the button then seems to do nothing.
    useEffect(() => {
        if (failedTries === 0) return;
        form.current?.querySelector<HTMLElement>(WRONG_FIELD)?.focus();
    }, [failedTries]);

    const { list: accountList, retry: retryAccounts } = useLoadedList(
        loadTriggerAccounts,
        ALL_SERVICES,
    );
    const accounts = itemsOf(accountList);
    const account = findAccount(accounts, accountId);

    const { list: eventList, retry: retryEvents } = useLoadedList(
        listComposioTriggerTypes,
        account?.toolkitSlug,
    );
    const events = itemsOf(eventList);
    const event = events.find((candidate) => candidate.slug === eventSlug);

    const isTaken = hasTrigger(existing, account, event);
    const canSave = Boolean(event) && !isTaken && !isSaving;

    const chooseEvent = (slug: string) => {
        setEventSlug(slug);
        setDraft({});
        setProblems({});
        setRefusal(null);
    };

    const chooseAccount = (id: string) => {
        setAccountId(id);
        chooseEvent('');
    };

    const changeField = (name: string, value: unknown) => {
        setDraft((current) => ({ ...current, [name]: value }));
        setProblems((current) => withoutProblem(current, name));
    };

    const close = () => {
        if (!isSaving) onClose();
    };

    const create = async (input: CreateComposioTriggerInput) => {
        setRefusal(null);
        setIsSaving(true);
        try {
            const result = await createComposioTrigger(input);
            if (result.success && result.data) onAdded(result.data);
            else setRefusal({ code: result.code, detail: result.error });
        } catch {
            setRefusal({});
        } finally {
            setIsSaving(false);
        }
    };

    const submit = (submitted: FormEvent) => {
        submitted.preventDefault();
        if (!canSave || !account || !event) return;
        const answer = buildTriggerConfig(event.fields, draft);
        setProblems(answer.problems);
        if (Object.keys(answer.problems).length > 0) {
            setFailedTries((count) => count + 1);
            return;
        }

        const input: CreateComposioTriggerInput = {
            toolkitSlug: account.toolkitSlug,
            triggerSlug: event.slug,
            composioConnectedAccountId: account.id,
        };
        if (Object.keys(answer.config).length > 0) input.config = answer.config;
        void create(input);
    };

    return (
        <Dialog open onOpenChange={close}>
            <DialogContent>
                <DialogClose onClose={close} />
                <DialogHeader className="pe-8">
                    <DialogTitle className="text-lg font-semibold text-text dark:text-text-dark">
                        {t('title')}
                    </DialogTitle>
                    <DialogDescription>{t('description')}</DialogDescription>
                </DialogHeader>

                {/* Enter in the search of a list must not send the form. */}
                <div className="space-y-4">
                    {accountList.state === 'loading' && <LoadingLine text={t('loadingAccounts')} />}
                    {accountList.state === 'failed' && (
                        <LoadFailure text={t('accountsFailed')} onRetry={retryAccounts} />
                    )}
                    {accountList.state === 'ready' && accounts.length === 0 && (
                        <div className="space-y-3 text-sm text-text dark:text-text-dark">
                            <p>{t('noAccounts')}</p>
                            <Button type="button" size="sm" onClick={onConnectAccount}>
                                {t('connectAccount')}
                            </Button>
                        </div>
                    )}
                    {accounts.length > 0 && (
                        <SearchableSelect
                            label={t('account')}
                            value={account?.id ?? ''}
                            onChange={chooseAccount}
                            disabled={isSaving}
                            placeholder={t('accountPlaceholder')}
                            hint={account?.id}
                            options={accounts.map((candidate) => ({
                                value: candidate.id,
                                label: candidate.toolkitName,
                                description: candidate.id,
                            }))}
                            testId="composio-trigger-account"
                        />
                    )}

                    {account && eventList.state === 'loading' && (
                        <LoadingLine text={t('loadingEvents')} />
                    )}
                    {account && eventList.state === 'failed' && (
                        <LoadFailure text={t('eventsFailed')} onRetry={retryEvents} />
                    )}
                    {account && eventList.state === 'ready' && events.length === 0 && (
                        <p className="text-sm text-text dark:text-text-dark">
                            {t('noEvents', { toolkit: account.toolkitName })}
                        </p>
                    )}
                    {account && events.length > 0 && (
                        <SearchableSelect
                            label={t('event')}
                            value={eventSlug}
                            onChange={chooseEvent}
                            disabled={isSaving}
                            placeholder={t('eventPlaceholder')}
                            hint={event?.description}
                            options={events.map((candidate) => ({
                                value: candidate.slug,
                                label: candidate.name,
                                description: candidate.description,
                            }))}
                            testId="composio-trigger-event"
                        />
                    )}
                    {isTaken && <p className="text-sm text-warning">{t('alreadyAdded')}</p>}
                </div>

                <form ref={form} noValidate onSubmit={submit} className="mt-4 space-y-4">
                    {event && !isTaken && (
                        <ComposioEventSettings
                            key={event.slug}
                            event={event}
                            draft={draft}
                            problems={problems}
                            onChange={changeField}
                        />
                    )}
                    {refusal && <RefusalNotice refusal={refusal} />}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={close} disabled={isSaving}>
                            {t('cancel')}
                        </Button>
                        <Button type="submit" disabled={!canSave} loading={isSaving}>
                            {t('save')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
