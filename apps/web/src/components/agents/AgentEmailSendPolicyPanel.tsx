'use client';

import { useMemo, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import type { AgentInboxMode } from '@ever-works/contracts';
import { Link } from '@/i18n/navigation';
import { CLOCK_TIME, useDateTimeText } from '@/components/ui/show-datetime';
import { ROUTES } from '@/lib/constants';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { isLostAnswer } from '@/lib/lost-answer';
import {
    AGENT_INBOX_CAP_FIELDS,
    AGENT_INBOX_CAP_FIELD_TO_CAP,
    RECOMMENDED_AGENT_INBOX_CAPS,
    hasNoConfiguredAgentLimits,
    initialCapInputs,
    parseCapInput,
    type AgentEmailSendPolicyView,
    type AgentInboxCapField,
} from '@/lib/agent-email-policy';
import type { AgentEmailAssignment, AgentInboxSettingsInput } from '@/lib/api/email-addresses';
import { EmailApprovalField, EmailLimitFields } from './EmailSendPolicyFields';
import {
    assignAgentAddressAction,
    removeAgentAddressAction,
    saveAgentInboxSettingsAction,
} from '@/app/[locale]/(dashboard)/agents/[id]/inbox/actions';

export interface AgentEmailAddressOption {
    id: string;
    address: string;
    direction: 'outbound' | 'inbound' | 'both';
}

interface Props {
    agentId: string;
    /** `null` when the policy could not be read — the panel then stays out of the way. */
    initialPolicy: AgentEmailSendPolicyView | null;
    initialAssignments: AgentEmailAssignment[];
    addresses: AgentEmailAddressOption[];
}

type Notice = { tone: 'ok' | 'error'; text: string } | null;

/**
 * Agent email (AW-05) — the per-Agent sending policy and address
 * assignments, on the Agent's Inbox tab.
 *
 * Everything here is a REQUEST to change policy. Enforcement happens on the
 * server when a message is sent, so this panel can be stale, closed or
 * bypassed without any message escaping review or a limit.
 */
export function AgentEmailSendPolicyPanel({
    agentId,
    initialPolicy,
    initialAssignments,
    addresses,
}: Props) {
    const t = useTranslations('dashboard.agentsPage.email');
    const dateTimeText = useDateTimeText();
    const answerOf = useAnswerOf();
    const [policy, setPolicy] = useState(initialPolicy);
    const [mode, setMode] = useState<AgentInboxMode>(initialPolicy?.meter.mode ?? 'draft-review');
    const [confirmingMode, setConfirmingMode] = useState<AgentInboxMode | null>(null);
    const [caps, setCaps] = useState<Record<AgentInboxCapField, string>>(() =>
        capsToInputs(initialPolicy),
    );
    const [assignments, setAssignments] = useState(initialAssignments);
    const [newAddressId, setNewAddressId] = useState('');
    const [newUse, setNewUse] = useState<'outbound' | 'inbound'>('outbound');
    const [policyNotice, setPolicyNotice] = useState<Notice>(null);
    const [addressNotice, setAddressNotice] = useState<Notice>(null);
    const [isSaving, startSaving] = useTransition();
    const [isAssigning, startAssigning] = useTransition();

    const invalidFields = useMemo(
        () => AGENT_INBOX_CAP_FIELDS.filter((field) => parseCapInput(caps[field]) === undefined),
        [caps],
    );

    if (!policy) return null;
    const { meter, inbox } = policy;
    const addressById = new Map(addresses.map((address) => [address.id, address]));

    const save = () => {
        if (invalidFields.length > 0) {
            setPolicyNotice({ tone: 'error', text: t('policy.invalidNumber') });
            return;
        }
        const input: AgentInboxSettingsInput = {};
        // Always name the mode on the first save: a new settings row would
        // otherwise start in draft review, silently changing what the Agent
        // does today.
        if (!inbox || mode !== meter.mode || meter.modeSource !== 'inbox') input.mode = mode;
        for (const field of AGENT_INBOX_CAP_FIELDS) {
            const next = parseCapInput(caps[field]);
            const current = inbox ? inbox.caps[AGENT_INBOX_CAP_FIELD_TO_CAP[field]] : null;
            if (next !== current) input[field] = next as number | null;
        }
        startSaving(async () => {
            const result = await answerOf(saveAgentInboxSettingsAction(agentId, input), {
                canRepeat: true,
            });
            if (isLostAnswer(result)) {
                setPolicyNotice({ tone: 'error', text: result.error });
                return;
            }
            if (result.ok) {
                setPolicy(result.policy);
                setMode(result.policy.meter.mode);
                setCaps(capsToInputs(result.policy));
                setPolicyNotice({ tone: 'ok', text: t('policy.saved') });
            } else {
                setPolicyNotice({ tone: 'error', text: t('policy.saveFailed') });
            }
        });
    };

    /**
     * Turn on the recommended per-Agent limits in one step. Names the mode
     * the Agent has today, so creating its settings never changes whether
     * its mail waits for review.
     */
    const applyRecommended = () => {
        const input: AgentInboxSettingsInput = { ...RECOMMENDED_AGENT_INBOX_CAPS };
        if (!inbox || meter.modeSource !== 'inbox') input.mode = meter.mode;
        startSaving(async () => {
            const result = await answerOf(saveAgentInboxSettingsAction(agentId, input), {
                canRepeat: true,
            });
            if (isLostAnswer(result)) {
                setPolicyNotice({ tone: 'error', text: result.error });
                return;
            }
            if (result.ok) {
                setPolicy(result.policy);
                setMode(result.policy.meter.mode);
                setCaps(capsToInputs(result.policy));
                setConfirmingMode(null);
                setPolicyNotice({ tone: 'ok', text: t('policy.recommendedApplied') });
            } else {
                setPolicyNotice({ tone: 'error', text: t('policy.saveFailed') });
            }
        });
    };

    const noConfiguredLimits = hasNoConfiguredAgentLimits(meter);

    const assign = () => {
        if (!newAddressId) return;
        startAssigning(async () => {
            const result = await answerOf(
                assignAgentAddressAction(agentId, {
                    emailAddressId: newAddressId,
                    direction: newUse,
                }),
            );
            if (isLostAnswer(result)) {
                setAddressNotice({ tone: 'error', text: result.error });
                return;
            }
            if (result.ok) {
                setAssignments((rows) => [...rows, result.assignment]);
                setNewAddressId('');
                setAddressNotice(null);
            } else {
                setAddressNotice({
                    tone: 'error',
                    text:
                        result.error === 'duplicate'
                            ? t('addresses.duplicate')
                            : t('addresses.failed'),
                });
            }
        });
    };

    const remove = (assignmentId: string) => {
        startAssigning(async () => {
            const result = await answerOf(removeAgentAddressAction(agentId, assignmentId));
            if (isLostAnswer(result)) {
                setAddressNotice({ tone: 'error', text: result.error });
                return;
            }
            if (result.ok) {
                setAssignments((rows) => rows.filter((row) => row.id !== assignmentId));
                setAddressNotice(null);
            } else {
                setAddressNotice({ tone: 'error', text: t('addresses.failed') });
            }
        });
    };

    const assignable = addresses.filter(
        (address) => address.direction === 'both' || address.direction === newUse,
    );

    return (
        <section className="space-y-6 rounded-lg border p-4" data-testid="agent-email-send-policy">
            <div className="space-y-3">
                <div>
                    <h2 className="text-lg font-semibold">{t('policy.title')}</h2>
                    <p className="text-sm text-muted-foreground">{t('policy.description')}</p>
                </div>

                {meter.pausedUntil ? (
                    <p
                        role="status"
                        className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200"
                    >
                        {t('policy.pausedUntil', {
                            time: dateTimeText(meter.pausedUntil, CLOCK_TIME),
                        })}
                    </p>
                ) : null}

                <EmailApprovalField
                    name={`email-mode-${agentId}`}
                    options={[
                        {
                            value: 'draft-review',
                            label: t('policy.modeDraftReview'),
                            sentAlone: 'nothing',
                        },
                        {
                            value: 'auto-send',
                            label: t('policy.modeAutoSend'),
                            sentAlone: 'to-anyone',
                            confirmText: t('policy.autoSendConfirm'),
                        },
                    ]}
                    value={mode}
                    onChange={setMode}
                    confirming={confirmingMode}
                    onConfirmingChange={setConfirmingMode}
                    hint={t(`policy.modeSource.${meter.modeSource}`)}
                />

                <div className="space-y-2">
                    <h3 className="text-sm font-medium">{t('policy.limitsTitle')}</h3>
                    {meter.enforced ? (
                        <p className="text-xs text-muted-foreground">{t('policy.limitsHint')}</p>
                    ) : (
                        <p className="text-xs text-amber-700 dark:text-amber-300">
                            {t('policy.enforcedOff')}
                        </p>
                    )}
                    {noConfiguredLimits ? (
                        <div
                            role="status"
                            className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200"
                            data-testid="email-no-limits-notice"
                        >
                            <p className="font-medium">{t('policy.noLimitsTitle')}</p>
                            <p>
                                {t('policy.noLimitsConfigured', {
                                    daily: RECOMMENDED_AGENT_INBOX_CAPS.dailySendCap,
                                    perMinute: RECOMMENDED_AGENT_INBOX_CAPS.burstSendCap,
                                    recipients: RECOMMENDED_AGENT_INBOX_CAPS.recipientBurstCap,
                                    perMessage:
                                        RECOMMENDED_AGENT_INBOX_CAPS.recipientsPerMessageCap,
                                })}
                            </p>
                            <button
                                type="button"
                                onClick={applyRecommended}
                                disabled={isSaving}
                                className="rounded-md border border-amber-400 bg-white px-2 py-1 text-sm font-medium disabled:opacity-50 dark:border-amber-500/40 dark:bg-transparent"
                            >
                                {t('policy.applyRecommended')}
                            </button>
                        </div>
                    ) : null}
                    <EmailLimitFields
                        fields={AGENT_INBOX_CAP_FIELDS.map((field) => ({
                            key: field,
                            label: t(`policy.fields.${field}`),
                            placeholder: t('policy.inheritPlaceholder'),
                        }))}
                        values={caps}
                        onChange={(field, value) =>
                            setCaps((prev) => ({ ...prev, [field]: value }))
                        }
                    />
                    <ul className="space-y-1 text-sm" data-testid="email-cap-meter">
                        {meter.windows.map((window) => (
                            <li key={window.kind} className="flex flex-wrap justify-between gap-2">
                                <span>{t(`policy.windows.${window.kind}`)}</span>
                                {window.source === 'unconfigured' ? (
                                    <span
                                        className="text-muted-foreground"
                                        data-testid={`email-cap-unconfigured-${window.kind}`}
                                    >
                                        {window.kind === 'recipientsPerMessage'
                                            ? t('policy.notConfigured')
                                            : t('policy.usageNotConfigured', { used: window.used })}
                                    </span>
                                ) : (
                                    <span className="text-muted-foreground">
                                        {window.kind === 'recipientsPerMessage'
                                            ? window.cap === null
                                                ? '—'
                                                : window.cap
                                            : window.cap === null
                                              ? t('policy.usageUnlimited', { used: window.used })
                                              : t('policy.usage', {
                                                    used: window.used,
                                                    cap: window.cap,
                                                })}{' '}
                                        ·{' '}
                                        {t('policy.sourceLabel', {
                                            source: t(`policy.source.${window.source}`),
                                        })}
                                    </span>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>

                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={save}
                        disabled={isSaving}
                        className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
                    >
                        {isSaving ? t('policy.saving') : t('policy.save')}
                    </button>
                    {policyNotice ? (
                        <span
                            role="status"
                            className={
                                policyNotice.tone === 'ok'
                                    ? 'text-sm text-green-700 dark:text-green-300'
                                    : 'text-sm text-red-700 dark:text-red-300'
                            }
                        >
                            {policyNotice.text}
                        </span>
                    ) : null}
                </div>
            </div>

            <div className="space-y-3 border-t pt-4">
                <div>
                    <h2 className="text-lg font-semibold">{t('addresses.title')}</h2>
                    <p className="text-sm text-muted-foreground">{t('addresses.description')}</p>
                </div>
                {assignments.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('addresses.empty')}</p>
                ) : (
                    <ul className="space-y-1 text-sm" data-testid="agent-email-assignments">
                        {assignments.map((row) => (
                            <li key={row.id} className="flex items-center justify-between gap-2">
                                <span>
                                    {row.address ??
                                        addressById.get(row.emailAddressId)?.address ??
                                        '—'}{' '}
                                    <span className="text-muted-foreground">
                                        · {t('addresses.usedFor')}:{' '}
                                        {row.direction === 'outbound'
                                            ? t('addresses.sending')
                                            : t('addresses.receiving')}
                                    </span>
                                </span>
                                <button
                                    type="button"
                                    onClick={() => remove(row.id)}
                                    disabled={isAssigning}
                                    className="rounded-md border px-2 py-0.5 text-xs disabled:opacity-50"
                                >
                                    {t('addresses.remove')}
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                {addresses.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                        {t('addresses.noAddresses')}{' '}
                        <Link href={ROUTES.DASHBOARD_SETTINGS_EMAILS} className="underline">
                            {t('addresses.manage')}
                        </Link>
                    </p>
                ) : (
                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            aria-label={t('addresses.choose')}
                            value={newAddressId}
                            onChange={(e) => setNewAddressId(e.target.value)}
                            className="rounded-md border px-2 py-1.5 text-sm"
                        >
                            <option value="">{t('addresses.choose')}</option>
                            {assignable.map((address) => (
                                <option key={address.id} value={address.id}>
                                    {address.address}
                                </option>
                            ))}
                        </select>
                        <select
                            aria-label={t('addresses.usedFor')}
                            value={newUse}
                            onChange={(e) => {
                                setNewUse(e.target.value as 'outbound' | 'inbound');
                                setNewAddressId('');
                            }}
                            className="rounded-md border px-2 py-1.5 text-sm"
                        >
                            <option value="outbound">{t('addresses.sending')}</option>
                            <option value="inbound">{t('addresses.receiving')}</option>
                        </select>
                        <button
                            type="button"
                            onClick={assign}
                            disabled={isAssigning || !newAddressId}
                            className="rounded-md border px-3 py-1.5 text-sm disabled:opacity-50"
                        >
                            {t('addresses.add')}
                        </button>
                    </div>
                )}
                {addressNotice ? (
                    <p role="status" className="text-sm text-red-700 dark:text-red-300">
                        {addressNotice.text}
                    </p>
                ) : null}
            </div>
        </section>
    );
}

function capsToInputs(policy: AgentEmailSendPolicyView | null): Record<AgentInboxCapField, string> {
    // Stored values for existing settings; for an Agent with none yet, the
    // recommended numbers pre-filled for every limit nothing configures.
    return initialCapInputs(policy);
}
