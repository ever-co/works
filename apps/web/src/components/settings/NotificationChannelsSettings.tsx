'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import type { NotificationChannel } from '@/lib/api/notification-channels';
import {
    createNotificationChannel,
    sendNotificationChannelTest,
    deleteNotificationChannel,
    type ChannelTestResult,
} from '@/app/actions/notification-channels';

interface Props {
    initialChannels: NotificationChannel[];
}

/** Texts under `notifications-v2.channels.fields`. */
type FieldLabelKey =
    | 'webhookUrl'
    | 'incomingWebhookUrl'
    | 'botToken'
    | 'chatId'
    | 'accessToken'
    | 'phoneNumberId'
    | 'recipient'
    | 'apiKey'
    | 'workflowId'
    | 'subscriberId';

interface ProviderField {
    key: string;
    labelKey: FieldLabelKey;
    type: 'text' | 'url' | 'password';
    /** An example that reads the same in every language. */
    placeholder?: string;
    placeholderKey?: 'chatIdPlaceholder';
}

interface ProviderDef {
    id: string;
    label: string;
    fields: ProviderField[];
}

/**
 * Add-channel wizard provider catalog. Each provider's `fields` map to the
 * `targetConfig` keys the matching channel plugin validates (see
 * `packages/plugins/<provider>-channel`).
 */
const PROVIDERS: ProviderDef[] = [
    {
        id: 'discord-channel',
        label: 'Discord',
        fields: [
            {
                key: 'webhookUrl',
                labelKey: 'webhookUrl',
                type: 'url',
                placeholder: 'https://discord.com/api/webhooks/…',
            },
        ],
    },
    {
        id: 'slack-channel',
        label: 'Slack',
        fields: [
            {
                key: 'webhookUrl',
                labelKey: 'incomingWebhookUrl',
                type: 'url',
                placeholder: 'https://hooks.slack.com/services/…',
            },
        ],
    },
    {
        id: 'telegram-channel',
        label: 'Telegram',
        fields: [
            {
                key: 'botToken',
                labelKey: 'botToken',
                type: 'password',
                placeholder: '123456:ABC-DEF…',
            },
            {
                key: 'chatId',
                labelKey: 'chatId',
                type: 'text',
                placeholderKey: 'chatIdPlaceholder',
            },
        ],
    },
    {
        id: 'whatsapp-channel',
        label: 'WhatsApp',
        fields: [
            { key: 'accessToken', labelKey: 'accessToken', type: 'password' },
            { key: 'phoneNumberId', labelKey: 'phoneNumberId', type: 'text' },
            { key: 'to', labelKey: 'recipient', type: 'text', placeholder: '+15551234567' },
        ],
    },
    {
        id: 'novu-channel',
        label: 'Novu',
        fields: [
            { key: 'apiKey', labelKey: 'apiKey', type: 'password' },
            { key: 'workflowId', labelKey: 'workflowId', type: 'text' },
            { key: 'subscriberId', labelKey: 'subscriberId', type: 'text' },
        ],
    },
];

function buttonText(isBusy: boolean, busyText: string, restText: string): string {
    if (isBusy) return busyText;
    return restText;
}

type TestState = { status: 'ok' | 'error'; message: string };

/**
 * EW-663 / EW-679 — Notification Channels settings UI.
 * Lists channels and provides the Add-channel wizard, per-row Test, and
 * Remove actions (all via server actions in `app/actions/notification-channels`).
 */
export function NotificationChannelsSettings({ initialChannels }: Props) {
    const t = useTranslations('notifications-v2.channels');
    const [channels, setChannels] = useState<NotificationChannel[]>(initialChannels);
    const [wizardOpen, setWizardOpen] = useState(false);
    const [testResults, setTestResults] = useState<Record<string, TestState>>({});
    // Per-channel pending sets — multiple rows can run Test/Remove
    // concurrently, so a single id can't be shared (Greptile P1).
    const [pendingTestIds, setPendingTestIds] = useState<ReadonlySet<string>>(new Set());
    const [pendingRemoveIds, setPendingRemoveIds] = useState<ReadonlySet<string>>(new Set());
    const [removeErrors, setRemoveErrors] = useState<Record<string, string>>({});
    const [, startTransition] = useTransition();

    function withId(set: ReadonlySet<string>, id: string, present: boolean): Set<string> {
        const next = new Set(set);
        if (present) next.add(id);
        else next.delete(id);
        return next;
    }

    function sentText(status: string | undefined): string {
        if (status === 'delivered') return t('testResult.sentDelivered');
        if (status === 'queued') return t('testResult.sentQueued');
        if (status) return `${t('testResult.sent')} (${status})`;
        return t('testResult.sent');
    }

    function toTestState(result: ChannelTestResult): TestState {
        if (result.success) {
            return { status: 'ok', message: sentText(result.status) };
        }
        return { status: 'error', message: result.error || t('testResult.failed') };
    }

    function handleTest(id: string) {
        setPendingTestIds((prev) => withId(prev, id, true));
        startTransition(async () => {
            const result = await sendNotificationChannelTest(id);
            setTestResults((prev) => ({ ...prev, [id]: toTestState(result) }));
            setPendingTestIds((prev) => withId(prev, id, false));
        });
    }

    function handleRemove(id: string) {
        setPendingRemoveIds((prev) => withId(prev, id, true));
        setRemoveErrors((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
        });
        startTransition(async () => {
            const result = await deleteNotificationChannel(id);
            if (result.success) {
                setChannels((prev) => prev.filter((c) => c.id !== id));
                setTestResults((prev) => {
                    const next = { ...prev };
                    delete next[id];
                    return next;
                });
            } else {
                setRemoveErrors((prev) => ({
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
                    className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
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
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead className="border-b text-muted-foreground">
                            <tr>
                                <th className="py-2 pe-4 text-start">{t('columns.name')}</th>
                                <th className="py-2 pe-4 text-start">{t('columns.provider')}</th>
                                <th className="py-2 pe-4 text-start">{t('columns.verified')}</th>
                                <th className="py-2"></th>
                            </tr>
                        </thead>
                        <tbody>
                            {channels.map((c) => {
                                const test = testResults[c.id];
                                const removeError = removeErrors[c.id];
                                const testing = pendingTestIds.has(c.id);
                                const removing = pendingRemoveIds.has(c.id);
                                return (
                                    <tr key={c.id} className="border-b">
                                        <td className="py-2 pe-4 font-medium">{c.name}</td>
                                        <td className="py-2 pe-4">{providerLabel(c.pluginId)}</td>
                                        <td className="py-2 pe-4">{c.verified ? '✓' : '—'}</td>
                                        <td className="py-2 text-end">
                                            <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                                                {removeError && (
                                                    <span className="text-xs text-red-600">
                                                        ✗ {removeError}
                                                    </span>
                                                )}
                                                {test && (
                                                    <span
                                                        className={
                                                            test.status === 'ok'
                                                                ? 'text-xs text-green-600'
                                                                : 'text-xs text-red-600'
                                                        }
                                                    >
                                                        {test.status === 'ok' ? '✓ ' : '✗ '}
                                                        {test.message}
                                                    </span>
                                                )}
                                                <button
                                                    type="button"
                                                    className="text-sm text-muted-foreground hover:text-foreground disabled:opacity-50"
                                                    disabled={testing}
                                                    onClick={() => handleTest(c.id)}
                                                >
                                                    {buttonText(
                                                        testing,
                                                        t('actions.testing'),
                                                        t('actions.test'),
                                                    )}
                                                </button>
                                                <button
                                                    type="button"
                                                    className="text-sm text-red-600 hover:text-red-700 disabled:opacity-50"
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

            {wizardOpen && (
                <AddChannelWizard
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

function providerLabel(pluginId: string): string {
    return PROVIDERS.find((p) => p.id === pluginId)?.label ?? pluginId;
}

function AddChannelWizard({
    onClose,
    onCreated,
}: {
    onClose: () => void;
    onCreated: (channel: NotificationChannel) => void;
}) {
    const t = useTranslations('notifications-v2.channels');
    const [provider, setProvider] = useState<ProviderDef>(PROVIDERS[0]);
    const [name, setName] = useState('');
    const [values, setValues] = useState<Record<string, string>>({});
    const [error, setError] = useState<string | null>(null);
    const [submitting, startSubmit] = useTransition();

    function setField(key: string, value: string) {
        setValues((prev) => ({ ...prev, [key]: value }));
    }

    function fieldPlaceholder(field: ProviderField): string | undefined {
        if (field.placeholderKey) return t(`fields.${field.placeholderKey}`);
        return field.placeholder;
    }

    /** Addresses, tokens and numbers read left to right in every language, a translated example does not. */
    function fieldDirection(field: ProviderField): 'ltr' | undefined {
        const showsTranslatedExample = Boolean(field.placeholderKey) && !values[field.key];
        if (showsTranslatedExample) return undefined;
        return 'ltr';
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
            const result = await createNotificationChannel({
                pluginId: provider.id,
                name: trimmedName,
                targetConfig,
            });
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

                {provider.fields.map((field) => (
                    <label key={field.key} className="block space-y-1">
                        <span className="text-sm font-medium">{t(`fields.${field.labelKey}`)}</span>
                        <input
                            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                            type={field.type === 'url' ? 'text' : field.type}
                            dir={fieldDirection(field)}
                            value={values[field.key] ?? ''}
                            onChange={(e) => setField(field.key, e.target.value)}
                            placeholder={fieldPlaceholder(field)}
                        />
                    </label>
                ))}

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
