'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import type { NotificationChannel } from '@/lib/api/notification-channels';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import {
    createNotificationChannel,
    sendNotificationChannelTest,
    deleteNotificationChannel,
    pauseNotificationChannel,
    type ChannelTestResult,
} from '@/app/actions/notification-channels';
import { Tooltip } from '@/components/ui/tooltip';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import type { LostAnswer } from '@/lib/lost-answer';
import { EditNotificationChannelDialog } from './EditNotificationChannelDialog';
import { ChannelLastMessage } from './ChannelLastMessage';
import { NotificationChannelDeliveriesDialog } from './NotificationChannelDeliveriesDialog';
import { NotificationChannelFields } from './NotificationChannelFields';
import { isFailure } from './notification-channel-deliveries';
import { isNameTaken } from './notification-channel-names';
import { PROVIDERS, providerLabel, type ProviderDef } from './notification-channel-providers';

interface Props {
    initialChannels: NotificationChannel[];
}

function buttonText(isBusy: boolean, busyText: string, restText: string): string {
    if (isBusy) return busyText;
    return restText;
}

const ROW_BUTTON = 'text-sm text-muted-foreground hover:text-foreground disabled:opacity-50';

/** With no room beside the name, the actions of a channel stand on a line of their own below it. */
const NARROW_TABLE = '@max-2xl:grid @max-2xl:grid-cols-[minmax(0,1fr)_auto_auto]';
const NARROW_GROUP = '@max-2xl:contents';
const NARROW_ROW =
    '@max-2xl:col-span-full @max-2xl:grid @max-2xl:grid-cols-subgrid @max-2xl:items-center';
const NARROW_ACTIONS = '@max-2xl:col-span-full @max-2xl:pt-0';

type TestState = { status: 'ok' | 'error'; message: string };

/** What a test changes in its row. Without an answer the row stays as it is. */
function changesByTest(result: ChannelTestResult | LostAnswer): Partial<NotificationChannel> {
    const patch: Partial<NotificationChannel> = {};
    // The failure that came with the page is no longer the last message.
    if (result.success) patch.lastDelivery = null;
    if ('verified' in result && result.verified !== undefined) patch.verified = result.verified;
    return patch;
}

/**
 * EW-663 / EW-679 — Notification Channels settings UI.
 * Lists channels and provides the Add-channel wizard and, per row, Test, Edit,
 * Pause / Resume, Recent deliveries and Remove (all via server actions in
 * `app/actions/notification-channels`).
 */
export function NotificationChannelsSettings({ initialChannels }: Props) {
    const t = useTranslations('notifications-v2.channels');
    const answerOf = useAnswerOf();
    const [channels, setChannels] = useState<NotificationChannel[]>(initialChannels);
    const [wizardOpen, setWizardOpen] = useState(false);
    const [testResults, setTestResults] = useState<Record<string, TestState>>({});
    // Per-channel pending sets — multiple rows can run Test/Remove
    // concurrently, so a single id can't be shared (Greptile P1).
    const [pendingTestIds, setPendingTestIds] = useState<ReadonlySet<string>>(new Set());
    const [pendingRemoveIds, setPendingRemoveIds] = useState<ReadonlySet<string>>(new Set());
    const [pendingPauseIds, setPendingPauseIds] = useState<ReadonlySet<string>>(new Set());
    const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
    const [editId, setEditId] = useState<string | null>(null);
    const [deliveriesId, setDeliveriesId] = useState<string | null>(null);
    const [, startTransition] = useTransition();

    function withId(set: ReadonlySet<string>, id: string, present: boolean): Set<string> {
        const next = new Set(set);
        if (present) next.add(id);
        else next.delete(id);
        return next;
    }

    const editedChannel = channels.find((c) => c.id === editId);
    const deliveriesChannel = channels.find((c) => c.id === deliveriesId);

    function clearRowError(id: string) {
        setRowErrors((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
        });
    }

    function clearTestResult(id: string) {
        setTestResults((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
        });
    }

    function changeChannel(id: string, patch: Partial<NotificationChannel>) {
        setChannels((prev) =>
            prev.map((c) => {
                if (c.id !== id) return c;
                return { ...c, ...patch };
            }),
        );
    }

    function sentText(status: string | undefined): string {
        if (status === 'delivered') return t('testResult.sentDelivered');
        if (status === 'queued') return t('testResult.sentQueued');
        if (status) return `${t('testResult.sent')} (${status})`;
        return t('testResult.sent');
    }

    function toTestState(result: ChannelTestResult | LostAnswer): TestState {
        if (result.success) {
            return { status: 'ok', message: sentText(result.status) };
        }
        return { status: 'error', message: result.error || t('testResult.failed') };
    }

    function handleTest(id: string) {
        setPendingTestIds((prev) => withId(prev, id, true));
        startTransition(async () => {
            const result = await answerOf(sendNotificationChannelTest(id), { canRepeat: true });
            setTestResults((prev) => ({ ...prev, [id]: toTestState(result) }));
            changeChannel(id, changesByTest(result));
            setPendingTestIds((prev) => withId(prev, id, false));
        });
    }

    function pauseFailedText(isPaused: boolean): string {
        if (isPaused) return t('errors.resumeFailed');
        return t('errors.pauseFailed');
    }

    /** Pauses the channel or resumes it. Answers with what went wrong, if anything. */
    async function savePause(channel: NotificationChannel): Promise<string | null> {
        const isPaused = Boolean(channel.disabledAt);
        const failedText = pauseFailedText(isPaused);
        try {
            const result = await pauseNotificationChannel(channel.id, !isPaused);
            if (!result.success || !result.channel) return result.error || failedText;
            changeChannel(channel.id, result.channel);
            return null;
        } catch {
            return failedText;
        }
    }

    function handlePause(channel: NotificationChannel) {
        const { id } = channel;
        setPendingPauseIds((prev) => withId(prev, id, true));
        clearRowError(id);
        startTransition(async () => {
            const error = await savePause(channel);
            if (error) setRowErrors((prev) => ({ ...prev, [id]: error }));
            setPendingPauseIds((prev) => withId(prev, id, false));
        });
    }

    function pauseText(isPaused: boolean, isBusy: boolean): string {
        if (isPaused) return buttonText(isBusy, t('actions.resuming'), t('actions.resume'));
        return buttonText(isBusy, t('actions.pausing'), t('actions.pause'));
    }

    function handleRemove(id: string) {
        setPendingRemoveIds((prev) => withId(prev, id, true));
        clearRowError(id);
        startTransition(async () => {
            const result = await answerOf(deleteNotificationChannel(id));
            if (result.success) {
                setChannels((prev) => prev.filter((c) => c.id !== id));
                clearTestResult(id);
            } else {
                setRowErrors((prev) => ({
                    ...prev,
                    [id]: result.error || t('errors.removeFailed'),
                }));
            }
            setPendingRemoveIds((prev) => withId(prev, id, false));
        });
    }

    return (
        <div className="space-y-6">
            <header className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="hyphens-auto break-words text-2xl font-semibold">
                        {t('title')}
                    </h1>
                    <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
                </div>
                <button
                    type="button"
                    className="shrink-0 whitespace-nowrap rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
                    onClick={() => setWizardOpen(true)}
                >
                    {t('addChannel')}
                </button>
            </header>

            {channels.length === 0 ? (
                <div className="rounded-lg border border-dashed p-8 text-center">
                    <p className="text-sm text-muted-foreground">{t('empty')}</p>
                </div>
            ) : (
                <div className="@container overflow-x-auto">
                    <table className={`w-full text-sm ${NARROW_TABLE}`}>
                        <thead className={`text-muted-foreground ${NARROW_GROUP}`}>
                            <tr className={`border-b ${NARROW_ROW}`}>
                                <th className="py-2 pe-4 text-start">{t('columns.name')}</th>
                                <th className="py-2 pe-4 text-start">{t('columns.provider')}</th>
                                <th className="py-2 pe-4 text-start">{t('columns.verified')}</th>
                                <th className="py-2 @max-2xl:hidden"></th>
                            </tr>
                        </thead>
                        <tbody className={NARROW_GROUP}>
                            {channels.map((c) => {
                                const test = testResults[c.id];
                                const rowError = rowErrors[c.id];
                                const testing = pendingTestIds.has(c.id);
                                const removing = pendingRemoveIds.has(c.id);
                                const pausing = pendingPauseIds.has(c.id);
                                const isPaused = Boolean(c.disabledAt);
                                // The result of a test in this row is newer.
                                const lastFailed =
                                    !test && Boolean(c.lastDelivery && isFailure(c.lastDelivery));
                                return (
                                    <tr key={c.id} className={`border-b ${NARROW_ROW}`}>
                                        <td className="py-2 pe-4 font-medium">
                                            <span className="flex flex-wrap items-center gap-x-2">
                                                {c.name}
                                                {isPaused && (
                                                    <span className="rounded-full border px-2 text-xs font-normal text-muted-foreground">
                                                        {t('paused')}
                                                    </span>
                                                )}
                                            </span>
                                            {lastFailed && (
                                                <span className="block text-xs font-normal text-red-600 dark:text-red-400">
                                                    {t('lastFailed')}
                                                </span>
                                            )}
                                            {!test && c.lastDelivery && (
                                                <ChannelLastMessage delivery={c.lastDelivery} />
                                            )}
                                        </td>
                                        <td className="py-2 pe-4">{providerLabel(c.pluginId)}</td>
                                        <td className="py-2 pe-4">
                                            {c.verified && (
                                                <Tooltip
                                                    content={t('verifiedHint')}
                                                    position="left"
                                                >
                                                    ✓
                                                </Tooltip>
                                            )}
                                            {!c.verified && '—'}
                                        </td>
                                        <td className={`py-2 text-end ${NARROW_ACTIONS}`}>
                                            <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 @max-2xl:justify-start @max-2xl:text-start">
                                                {rowError && (
                                                    <span className="basis-full text-xs text-red-600 dark:text-red-400">
                                                        ✗ {rowError}
                                                    </span>
                                                )}
                                                {test && (
                                                    <span
                                                        className={
                                                            test.status === 'ok'
                                                                ? 'basis-full text-xs text-green-600 dark:text-green-400'
                                                                : 'basis-full text-xs text-red-600 dark:text-red-400'
                                                        }
                                                    >
                                                        {test.status === 'ok' ? '✓ ' : '✗ '}
                                                        {test.message}
                                                    </span>
                                                )}
                                                {!isPaused && (
                                                    <button
                                                        type="button"
                                                        className={ROW_BUTTON}
                                                        disabled={testing}
                                                        onClick={() => handleTest(c.id)}
                                                    >
                                                        {buttonText(
                                                            testing,
                                                            t('actions.testing'),
                                                            t('actions.test'),
                                                        )}
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    className={ROW_BUTTON}
                                                    disabled={pausing}
                                                    onClick={() => setEditId(c.id)}
                                                >
                                                    {t('actions.edit')}
                                                </button>
                                                <button
                                                    type="button"
                                                    className={ROW_BUTTON}
                                                    disabled={pausing}
                                                    onClick={() => handlePause(c)}
                                                >
                                                    {pauseText(isPaused, pausing)}
                                                </button>
                                                <button
                                                    type="button"
                                                    className={ROW_BUTTON}
                                                    onClick={() => setDeliveriesId(c.id)}
                                                >
                                                    {t('actions.deliveries')}
                                                </button>
                                                <button
                                                    type="button"
                                                    className="text-sm text-red-600 hover:text-red-700 disabled:opacity-50 dark:text-red-400 dark:hover:text-red-300"
                                                    disabled={removing}
                                                    onClick={() => handleRemove(c.id)}
                                                >
                                                    {buttonText(
                                                        removing,
                                                        t('actions.removing'),
                                                        t('actions.remove'),
                                                    )}
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {editedChannel && (
                <EditNotificationChannelDialog
                    channel={editedChannel}
                    channels={channels}
                    onClose={() => setEditId(null)}
                    onSaved={(channel) => {
                        changeChannel(channel.id, channel);
                        // The result belongs to the details that were just replaced.
                        clearTestResult(channel.id);
                        setEditId(null);
                    }}
                />
            )}

            {deliveriesChannel && (
                <NotificationChannelDeliveriesDialog
                    channel={deliveriesChannel}
                    onClose={() => setDeliveriesId(null)}
                />
            )}

            {wizardOpen && (
                <AddChannelWizard
                    channels={channels}
                    onClose={() => setWizardOpen(false)}
                    onCreated={(channel) => {
                        setChannels((prev) => [...prev, channel]);
                        setWizardOpen(false);
                    }}
                />
            )}
        </div>
    );
}

function AddChannelWizard({
    channels,
    onClose,
    onCreated,
}: {
    channels: readonly NotificationChannel[];
    onClose: () => void;
    onCreated: (channel: NotificationChannel) => void;
}) {
    const t = useTranslations('notifications-v2.channels');
    const answerOf = useAnswerOf();
    const [provider, setProvider] = useState<ProviderDef>(PROVIDERS[0]);
    const [name, setName] = useState('');
    const [values, setValues] = useState<Record<string, string>>({});
    const [error, setError] = useState<string | null>(null);
    const [submitting, startSubmit] = useTransition();

    function setField(key: string, value: string) {
        setValues((prev) => ({ ...prev, [key]: value }));
    }

    function selectProvider(id: string) {
        const next = PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];
        setProvider(next);
        setValues({});
        setError(null);
    }

    function submit() {
        setError(null);
        const trimmedName = name.trim();
        if (!trimmedName) {
            setError(t('errors.fieldRequired', { field: t('columns.name') }));
            return;
        }
        if (isNameTaken(channels, provider.id, trimmedName)) {
            setError(t('errors.nameTaken', { provider: provider.label }));
            return;
        }
        // `let` (not const) per the team style rule for objects whose
        // properties are assigned after declaration (Greptile).
        let targetConfig: Record<string, string> = {};
        for (const field of provider.fields) {
            const v = (values[field.key] ?? '').trim();
            if (!v) {
                setError(t('errors.fieldRequired', { field: t(`fields.${field.labelKey}`) }));
                return;
            }
            targetConfig[field.key] = v;
        }
        startSubmit(async () => {
            const creation = createNotificationChannel({
                pluginId: provider.id,
                name: trimmedName,
                targetConfig,
            });
            const result = await answerOf(creation);
            if (result.success && result.channel) {
                onCreated(result.channel);
            } else {
                setError(result.error || t('errors.createFailed'));
            }
        });
    }

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            role="dialog"
            aria-modal="true"
            aria-label={t('dialog.label')}
        >
            <div className="w-full max-w-md space-y-4 rounded-lg border bg-background p-6 shadow-lg">
                <div>
                    <h2 className="text-lg font-semibold">{t('addChannel')}</h2>
                    <p className="text-sm text-muted-foreground">{t('dialog.description')}</p>
                </div>

                <label className="block space-y-1">
                    <span className="text-sm font-medium">{t('columns.provider')}</span>
                    <select
                        className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                        value={provider.id}
                        onChange={(e) => selectProvider(e.target.value)}
                    >
                        {PROVIDERS.map((p) => (
                            <option key={p.id} value={p.id}>
                                {p.label}
                            </option>
                        ))}
                    </select>
                </label>

                <label className="block space-y-1">
                    <span className="text-sm font-medium">{t('columns.name')}</span>
                    <input
                        className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={t('dialog.namePlaceholder', { provider: provider.label })}
                    />
                </label>

                <NotificationChannelFields
                    fields={provider.fields}
                    values={values}
                    onChange={setField}
                />

                {error && <p className="text-sm text-red-600">{error}</p>}

                <div className="flex justify-end gap-3 pt-2">
                    <button
                        type="button"
                        className="rounded-md border px-4 py-2 text-sm font-medium"
                        onClick={onClose}
                        disabled={submitting}
                    >
                        {t('dialog.cancel')}
                    </button>
                    <button
                        type="button"
                        className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
                        onClick={submit}
                        disabled={submitting}
                    >
                        {buttonText(submitting, t('dialog.creating'), t('dialog.create'))}
                    </button>
                </div>
            </div>
        </div>
    );
}
