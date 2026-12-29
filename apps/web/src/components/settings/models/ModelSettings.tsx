'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { AlertTriangle, KeyRound, Plus } from 'lucide-react';
import type { ModelAccountView, ModelProviderView } from '@ever-works/contracts';
import {
    checkModelAccountAction,
    reorderModelAccountsAction,
    updateModelAccountAction,
    type ModelAccountActionResult,
    type ModelAccountRefusal,
} from '@/app/actions/settings/model-accounts';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/lib/constants';
import { readableErrorMessage } from '@/lib/readable-error-message';
import type { ModelAccountList } from '@/lib/api/model-accounts';
import { AddModelAccountDialog } from './AddModelAccountDialog';
import type { ModelAccountRowAction } from './ModelAccountRow';
import { ProviderAccountsSection } from './ProviderAccountsSection';
import { RemoveModelAccountDialog } from './RemoveModelAccountDialog';
import { RenameModelAccountDialog } from './RenameModelAccountDialog';
import { ReplaceModelAccountKeyDialog } from './ReplaceModelAccountKeyDialog';
import {
    MODEL_ACCOUNTS_ANCHOR,
    groupAccountsByProvider,
    isOutdatedScreen,
    moveAccount,
    reachedLimit,
    readOnlyHint,
    type MoveDirection,
    type ProviderAccounts,
} from './model-accounts.shared';
import { useRefusalMessage } from './use-refusal-message';

interface ModelSettingsProps {
    /** Null when the accounts could not be read. */
    list: ModelAccountList | null;
    /** Null when the installed providers could not be read. */
    providers: ModelProviderView[] | null;
    /** A link on another part of the app asked to add a key for this AI provider. */
    addForProvider?: string;
}

type OpenDialog =
    | { kind: 'add'; providerPluginId: string | null }
    | { kind: 'rename'; account: ModelAccountView }
    | { kind: 'replaceKey'; account: ModelAccountView; provider: ModelProviderView }
    | { kind: 'remove'; account: ModelAccountView; siblings: ModelAccountView[] };

const NO_ACCOUNTS: ModelAccountView[] = [];

function addDialogFor(providerPluginId: string | undefined): OpenDialog | null {
    if (!providerPluginId) return null;
    return { kind: 'add', providerPluginId };
}

/**
 * Settings → Models: the workspace's accounts per AI provider, in the order
 * the agents use them, with the health of each one.
 */
export function ModelSettings({ list, providers, addForProvider }: ModelSettingsProps) {
    const t = useTranslations('dashboard.settings.models');
    const refusalMessage = useRefusalMessage();
    const router = useRouter();
    const [dialog, setDialog] = useState(() => addDialogFor(addForProvider));
    const [pending, startTransition] = useTransition();

    const loaded = list?.accounts ?? NO_ACCOUNTS;
    const [accounts, setAccounts] = useState(loaded);
    const [shownList, setShownList] = useState(list);
    // The server sent a newer list (after a change, or for another workspace): it wins.
    if (shownList !== list) {
        setShownList(list);
        setAccounts(loaded);
    }

    const [openedFor, setOpenedFor] = useState(addForProvider);
    // A link to this same page brings a provider without mounting the page again.
    if (openedFor !== addForProvider) {
        setOpenedFor(addForProvider);
        if (addForProvider) setDialog(addDialogFor(addForProvider));
    }

    const refresh = () => startTransition(() => router.refresh());
    const closeDialog = () => {
        setDialog(null);
        // Without the provider in the address, the same link opens the dialog again.
        if (addForProvider) router.replace(ROUTES.DASHBOARD_SETTINGS_MODELS, { scroll: false });
    };

    if (list === null) {
        return (
            <div className="space-y-6">
                <ModelSettingsHeader />
                <div
                    role="alert"
                    className="flex flex-wrap items-start gap-3 rounded-lg border border-warning/20 bg-warning/10 p-4"
                    data-testid="model-accounts-load-error"
                >
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
                    <div className="min-w-0 flex-1 basis-60 space-y-1">
                        <p className="text-sm font-medium text-text dark:text-text-dark">
                            {t('loadError.title')}
                        </p>
                        <p className="text-sm text-text-muted dark:text-text-muted-dark">
                            {t('loadError.body')}
                        </p>
                    </div>
                    <Button size="sm" onClick={refresh} loading={pending}>
                        {t('loadError.retry')}
                    </Button>
                </div>
            </div>
        );
    }

    const canManage = list.canManage;
    const addable = (providers ?? []).filter((provider) => provider.acceptsAccounts);
    const groups = groupAccountsByProvider(accounts, providers ?? []);
    const isAddBlocked = !canManage || addable.length === 0;
    const readOnlyTitle = readOnlyHint(canManage, t('readOnly'));
    const listedIds = groups.map((group) => group.providerPluginId);
    // A provider in the list has its own button, which knows it already.
    const hasUnlistedProvider = addable.some((one) => !listedIds.includes(one.providerPluginId));

    const replaceAccount = (changed: ModelAccountView) => {
        setAccounts((current) =>
            current.map((account) => {
                if (account.id === changed.id) return changed;
                return account;
            }),
        );
    };

    const showAdded = () => {
        closeDialog();
        refresh();
    };

    const showChanged = (changed: ModelAccountView) => {
        closeDialog();
        replaceAccount(changed);
    };

    const showRemoved = (removed: ModelAccountView) => {
        closeDialog();
        setAccounts((current) => current.filter((account) => account.id !== removed.id));
        refresh();
    };

    const readAgainWhenOutdated = (refusal: ModelAccountRefusal) => {
        if (isOutdatedScreen(refusal)) refresh();
    };

    const runOnAccount = <T,>(
        account: ModelAccountView,
        change: () => Promise<ModelAccountActionResult<T>>,
        onDone: (data: T) => void,
    ) => {
        startTransition(async () => {
            try {
                const result = await change();
                if (result.success) {
                    onDone(result.data);
                    return;
                }
                const context = {
                    providerName: account.providerName,
                    accountName: account.label,
                };
                toast.error(refusalMessage(result.refusal, context));
                readAgainWhenOutdated(result.refusal);
            } catch (failure) {
                toast.error(readableErrorMessage(failure, t('errors.generic')));
            }
        });
    };

    const move = (group: ProviderAccounts, account: ModelAccountView, direction: MoveDirection) => {
        const expectedOrder = group.accounts.map((one) => one.id);
        const orderedIds = moveAccount(group.accounts, account.id, direction);
        runOnAccount(
            account,
            () =>
                reorderModelAccountsAction({
                    providerPluginId: group.providerPluginId,
                    orderedIds,
                    expectedOrder,
                }),
            (reordered) => {
                setAccounts((current) => {
                    const others = current.filter(
                        (one) => one.providerPluginId !== group.providerPluginId,
                    );
                    return [...others, ...reordered];
                });
                toast.success(t('messages.moved'));
            },
        );
    };

    const togglePause = (account: ModelAccountView) => {
        const enabled = !account.enabled;
        runOnAccount(
            account,
            () => updateModelAccountAction(account.id, { enabled }),
            (changed) => {
                replaceAccount(changed);
                if (enabled) {
                    showResumed(changed);
                    return;
                }
                toast.success(t('messages.paused', { name: changed.label }));
            },
        );
    };

    /** Resuming does not mend a key: agents still skip an account whose key is refused or expired. */
    const showResumed = (resumed: ModelAccountView) => {
        const problem = keyProblemText(resumed);
        if (problem) {
            toast.warning(problem);
            return;
        }
        toast.success(t('messages.resumed', { name: resumed.label }));
    };

    const keyProblemText = (account: ModelAccountView): string | null => {
        const values = { name: account.label, provider: account.providerName };
        if (account.health === 'invalid') return t('messages.checkRefused', values);
        if (account.health === 'expired') return t('messages.checkExpired', values);
        return null;
    };

    const check = (account: ModelAccountView) => {
        runOnAccount(
            account,
            () => checkModelAccountAction(account.id),
            (checked) => {
                replaceAccount(checked);
                showCheckResult(checked);
            },
        );
    };

    const showCheckResult = (checked: ModelAccountView) => {
        const problem = keyProblemText(checked);
        if (problem) {
            toast.error(problem);
            return;
        }
        const values = { name: checked.label, provider: checked.providerName };
        const isWorking = checked.health === 'working' || checked.health === 'expiring';
        if (isWorking) {
            toast.success(t('messages.checkWorking', values));
            return;
        }
        toast.warning(t('messages.checkUnknown', values));
    };

    const runRowAction = (
        group: ProviderAccounts,
        account: ModelAccountView,
        action: ModelAccountRowAction,
    ) => {
        switch (action) {
            case 'moveUp':
                move(group, account, 'up');
                return;
            case 'moveDown':
                move(group, account, 'down');
                return;
            case 'check':
                check(account);
                return;
            case 'togglePause':
                togglePause(account);
                return;
            case 'rename':
                setDialog({ kind: 'rename', account });
                return;
            case 'replaceKey':
                if (group.provider) {
                    setDialog({ kind: 'replaceKey', account, provider: group.provider });
                }
                return;
            case 'remove':
                setDialog({ kind: 'remove', account, siblings: group.accounts });
        }
    };

    return (
        <div className="space-y-6 scroll-mt-20" id={MODEL_ACCOUNTS_ANCHOR}>
            <ModelSettingsHeader>
                {accounts.length > 0 && hasUnlistedProvider && (
                    <Button
                        onClick={() => setDialog({ kind: 'add', providerPluginId: null })}
                        disabled={isAddBlocked}
                        title={readOnlyTitle}
                        data-testid="model-accounts-add"
                    >
                        <Plus className="h-4 w-4" />
                        {t('actions.addProvider')}
                    </Button>
                )}
            </ModelSettingsHeader>

            {!canManage && (
                <p
                    className="rounded-lg border border-border bg-surface-secondary/40 px-3 py-2 text-sm text-text-muted dark:border-border-dark dark:bg-surface-secondary-dark/40 dark:text-text-muted-dark"
                    data-testid="model-accounts-read-only"
                >
                    {t('readOnly')}
                </p>
            )}

            {providers === null && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/20 bg-warning/10 px-3 py-2"
                >
                    <p className="min-w-0 flex-1 basis-60 text-sm text-text dark:text-text-dark">
                        {t('providersError')}
                    </p>
                    <Button size="sm" onClick={refresh} loading={pending}>
                        {t('loadError.retry')}
                    </Button>
                </div>
            )}

            {accounts.length === 0 && (
                <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border p-8 text-center dark:border-border-dark">
                    <KeyRound className="h-8 w-8 text-text-muted dark:text-text-muted-dark" />
                    <p className="text-sm font-medium text-text dark:text-text-dark">
                        {t('empty.title')}
                    </p>
                    <p className="max-w-md text-sm text-text-muted dark:text-text-muted-dark">
                        {t('empty.body')}
                    </p>
                    {providers !== null && addable.length === 0 ? (
                        <p className="max-w-md text-sm text-text-muted dark:text-text-muted-dark">
                            {t('empty.noProviders')}
                        </p>
                    ) : (
                        <Button
                            onClick={() => setDialog({ kind: 'add', providerPluginId: null })}
                            disabled={isAddBlocked}
                            title={readOnlyTitle}
                            data-testid="model-accounts-add-first"
                        >
                            {t('empty.action')}
                        </Button>
                    )}
                </div>
            )}

            {accounts.length > 0 && (
                <p className="text-sm text-text-muted dark:text-text-muted-dark">
                    {t('orderHint')}
                </p>
            )}

            {groups.map((group) => (
                <ProviderAccountsSection
                    key={group.providerPluginId}
                    group={group}
                    limit={reachedLimit(accounts, group.providerPluginId)}
                    isUninstalled={providers !== null && group.provider === null}
                    canManage={canManage}
                    pending={pending}
                    onAdd={() =>
                        setDialog({ kind: 'add', providerPluginId: group.providerPluginId })
                    }
                    onRowAction={(account, action) => runRowAction(group, account, action)}
                />
            ))}

            {dialog?.kind === 'add' && !isAddBlocked && (
                <AddModelAccountDialog
                    providers={addable}
                    accounts={accounts}
                    providerPluginId={addableIdOf(dialog.providerPluginId, addable)}
                    onAdded={showAdded}
                    onClose={closeDialog}
                />
            )}
            {dialog?.kind === 'rename' && (
                <RenameModelAccountDialog
                    account={dialog.account}
                    onRenamed={showChanged}
                    onRefused={readAgainWhenOutdated}
                    onClose={closeDialog}
                />
            )}
            {dialog?.kind === 'replaceKey' && (
                <ReplaceModelAccountKeyDialog
                    account={dialog.account}
                    provider={dialog.provider}
                    onReplaced={showChanged}
                    onRefused={readAgainWhenOutdated}
                    onClose={closeDialog}
                />
            )}
            {dialog?.kind === 'remove' && (
                <RemoveModelAccountDialog
                    account={dialog.account}
                    siblings={dialog.siblings}
                    onRemoved={showRemoved}
                    onRefused={readAgainWhenOutdated}
                    onClose={closeDialog}
                />
            )}
        </div>
    );
}

/** A provider that takes no accounts (or is gone) leaves the choice to the person. */
function addableIdOf(
    providerPluginId: string | null,
    addable: readonly ModelProviderView[],
): string | null {
    const isAddable = addable.some((one) => one.providerPluginId === providerPluginId);
    if (!isAddable) return null;
    return providerPluginId;
}

function ModelSettingsHeader({ children }: { children?: React.ReactNode }) {
    const t = useTranslations('dashboard.settings.models');
    return (
        <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-60">
                <h2 className="mb-2 text-xl font-semibold text-text dark:text-text-dark">
                    {t('title')}
                </h2>
                <p className="text-sm text-text-muted dark:text-text-muted-dark">{t('subtitle')}</p>
            </div>
            {children}
        </div>
    );
}
