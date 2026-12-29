'use client';

import { useId, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import type { EmailSendCapField } from '@ever-works/contracts';
import {
    saveOrganizationSendPolicyAction,
    type SaveSendPolicyResult,
} from '@/app/actions/settings/organization-agent-email';
import { EmailApprovalField, EmailLimitFields } from '@/components/agents/EmailSendPolicyFields';
import { Button } from '@/components/ui/button';
import type { EmailApprovalChoice } from '@/lib/agent-email-policy';
import {
    ORGANIZATION_ACCOUNT_CAP_FIELDS,
    ORGANIZATION_AGENT_CAP_FIELDS,
    hasInvalidLimit,
    mailSentAloneByPlatform,
    sendPolicyChanges,
    sendPolicyDraft,
    type OrganizationSendPolicyView,
} from '@/lib/organization-email-policy';

interface Props {
    organizationSlug: string;
    initialView: OrganizationSendPolicyView;
}

type Notice = { tone: 'ok' | 'error'; text: string } | null;

/** The save broke on the way to the server. */
const NOT_SAVED: SaveSendPolicyResult = { ok: false, error: 'failed', message: null };

/** The organization's default way of sending and its limits. A member who is no admin reads it only. */
export function OrganizationSendPolicyForm({ organizationSlug, initialView }: Props) {
    const t = useTranslations('organizations.settings.agentEmail');
    const tPolicy = useTranslations('dashboard.agentsPage.email.policy');
    const modeName = useId();
    const [view, setView] = useState(initialView);
    const [draft, setDraft] = useState(() => sendPolicyDraft(initialView.policy));
    const [confirmingMode, setConfirmingMode] = useState<EmailApprovalChoice | null>(null);
    const [notice, setNotice] = useState<Notice>(null);
    const [isSaving, startSaving] = useTransition();

    const { platform, policy } = view;
    const isReadOnly = view.canManage === false;
    const isLocked = isReadOnly || isSaving;
    const changes = sendPolicyChanges(policy, draft);
    const isInvalid = hasInvalidLimit(draft);
    const isDirty = isInvalid || Object.keys(changes).length > 0;

    const platformText = (field: EmailSendCapField): string => {
        const limit = platform.configuredCaps[field];
        // A platform limit that is missing or 0 limits nothing.
        if (!limit) return t('platformNoLimit');
        return t('platformLimit', { limit });
    };

    const limitLabels: Record<EmailSendCapField, string> = {
        inboxDailySends: tPolicy('fields.dailySendCap'),
        inboxBurstSends: tPolicy('fields.burstSendCap'),
        inboxBurstRecipients: tPolicy('fields.recipientBurstCap'),
        recipientsPerMessage: tPolicy('fields.recipientsPerMessageCap'),
        workspaceDailySends: tPolicy('fields.dailySendCap'),
        workspaceMonthlySends: t('monthlySends'),
    };

    const limitFields = (fields: readonly EmailSendCapField[]) => (
        <EmailLimitFields
            fields={fields.map((field) => ({
                key: field,
                label: limitLabels[field],
                placeholder: platformText(field),
            }))}
            values={draft.caps}
            onChange={(field, value) => {
                setNotice(null);
                setDraft((prev) => ({ ...prev, caps: { ...prev.caps, [field]: value } }));
            }}
            noLimitText={t('noLimit')}
            disabled={isLocked}
        />
    );

    const failureText = (result: Extract<SaveSendPolicyResult, { ok: false }>): string => {
        if (result.error === 'forbidden') return t('forbidden');
        return result.message ?? t('saveFailed');
    };

    const save = () => {
        if (isInvalid) {
            setNotice({ tone: 'error', text: tPolicy('invalidNumber') });
            return;
        }
        setNotice(null);
        startSaving(async () => {
            const result = await saveOrganizationSendPolicyAction(organizationSlug, changes).catch(
                () => NOT_SAVED,
            );
            if (!result.ok) {
                setNotice({ tone: 'error', text: failureText(result) });
                return;
            }
            setView(result.view);
            setDraft(sendPolicyDraft(result.view.policy));
            setNotice({ tone: 'ok', text: tPolicy('saved') });
        });
    };

    return (
        <div className="space-y-5" data-testid="organization-send-policy">
            {isReadOnly ? (
                <p
                    role="note"
                    className="text-sm text-text-secondary dark:text-text-secondary-dark"
                    data-testid="organization-send-policy-read-only"
                >
                    {t('readOnly')}
                </p>
            ) : null}

            <EmailApprovalField
                name={modeName}
                options={[
                    {
                        value: 'inherit',
                        label: t('modePlatform', { mode: t(`mode.${platform.defaultMode}`) }),
                        sentAlone: mailSentAloneByPlatform(platform.defaultMode),
                        confirmText: t('autoSendConfirmPlatform'),
                    },
                    {
                        value: 'draft-review',
                        label: t('modeDraftReview'),
                        sentAlone: 'nothing',
                    },
                    {
                        value: 'auto-send',
                        label: t('modeAutoSend'),
                        sentAlone: 'to-anyone',
                        confirmText: t('autoSendConfirm'),
                    },
                ]}
                value={draft.mode}
                onChange={(mode) => {
                    setNotice(null);
                    setDraft((prev) => ({ ...prev, mode }));
                }}
                confirming={confirmingMode}
                onConfirmingChange={setConfirmingMode}
                disabled={isLocked}
            />

            <div className="space-y-4">
                <div>
                    <h4 className="text-sm font-medium">{tPolicy('limitsTitle')}</h4>
                    {platform.enforced ? (
                        <p className="text-xs text-muted-foreground">{t('limitsHint')}</p>
                    ) : (
                        <p className="text-xs text-amber-700 dark:text-amber-400">
                            {tPolicy('enforcedOff')}
                        </p>
                    )}
                </div>
                <div className="space-y-2">
                    <h5 className="text-xs font-medium text-text-secondary dark:text-text-secondary-dark">
                        {t('perAgent')}
                    </h5>
                    {limitFields(ORGANIZATION_AGENT_CAP_FIELDS)}
                </div>
                <div className="space-y-2">
                    <h5 className="text-xs font-medium text-text-secondary dark:text-text-secondary-dark">
                        {t('perAccount')}
                    </h5>
                    <p className="text-xs text-muted-foreground">{t('perAccountHint')}</p>
                    {limitFields(ORGANIZATION_ACCOUNT_CAP_FIELDS)}
                </div>
            </div>

            {isReadOnly ? null : (
                <div className="flex flex-wrap items-center gap-3">
                    <Button
                        type="button"
                        onClick={save}
                        loading={isSaving}
                        disabled={isSaving || !isDirty}
                        data-testid="organization-send-policy-save"
                    >
                        {tPolicy('save')}
                    </Button>
                    {notice ? <SaveNotice {...notice} /> : null}
                </div>
            )}
        </div>
    );
}

function SaveNotice({ tone, text }: NonNullable<Notice>) {
    if (tone === 'ok') {
        return (
            <span role="status" className="text-sm text-success">
                {text}
            </span>
        );
    }
    return (
        <span role="alert" className="text-sm text-danger">
            {text}
        </span>
    );
}
