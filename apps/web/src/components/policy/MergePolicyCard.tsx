'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { GitMerge, Loader2, RotateCcw } from 'lucide-react';
import type { MergePolicyOverride, MergePolicyScope } from '@ever-works/contracts';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useMergePolicy } from '@/lib/hooks/use-merge-policy';
import {
    clearField,
    fieldOriginKey,
    formatBranchList,
    isOverridden,
    MERGE_POLICY_UI_METHODS,
    parseBranchList,
    policySummaryKey,
    resolveFieldOrigins,
    setField,
    toggleMergeMethod,
    type MergePolicyField,
} from '@/lib/merge-policy';
import { readableErrorMessage } from '@/lib/readable-error-message';

export interface MergePolicyCardProps {
    /** Which scope's override this card edits. */
    scope: MergePolicyScope;
    /** Resolution inputs — pass whichever identifies the card's subject. */
    workId?: string | null;
    agentId?: string | null;
    organizationId?: string | null;
    /** The override CURRENTLY stored on this scope's row (`null` = inherit all). */
    storedOverride: MergePolicyOverride | null;
    /**
     * Persist the scope-local override. `null` clears it entirely. The
     * caller owns the transport (server action / PATCH), because each
     * scope already has its own write path and this feature adds a field
     * to those rather than a parallel one.
     */
    onSave: (next: MergePolicyOverride | null) => Promise<{ success: boolean; error?: string }>;
    title: string;
    subtitle: string;
    /** Test-id prefix so the three mounts stay individually addressable. */
    testIdPrefix: string;
}

/**
 * Merge-policy matrix (Wave 3, founder decision D4) — the settings card,
 * shared by the Work, Agent and organization mounts.
 *
 * The whole design problem here is INHERITANCE LEGIBILITY. A resolved
 * policy is a field-by-field fold of up to five layers, so a card that
 * showed only the effective values would be actively misleading: a user
 * would turn a switch off, see no change on a sibling Work, and conclude
 * the feature is broken. So every control renders three things — the
 * effective value, where that value came from ("Inherited from
 * organization"), and, when THIS scope owns it, a reset-to-inherit
 * control that DELETES the key rather than writing a falsy value.
 *
 * The card never resolves policy itself: it reads
 * `GET /api/merge-policy/resolve`, which returns the same chain the
 * runtime decision point uses. One resolver, one truth.
 */
export function MergePolicyCard({
    scope,
    workId,
    agentId,
    organizationId,
    storedOverride,
    onSave,
    title,
    subtitle,
    testIdPrefix,
}: MergePolicyCardProps) {
    const t = useTranslations('dashboard.mergePolicyCard');
    const locale = useLocale();
    const { resolution, isLoading, hasFailed, refresh } = useMergePolicy({
        workId,
        agentId,
        organizationId,
    });
    const [draft, setDraft] = useState<MergePolicyOverride | null>(storedOverride);
    const [branchText, setBranchText] = useState('');
    const hasUnsavedBranches = useRef(false);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);

    // Re-seed whenever the server-confirmed override changes (a save, or a
    // parent refresh). Keyed on the serialized value so an unchanged
    // object identity from a re-render never clobbers an in-progress edit.
    const storedKey = JSON.stringify(storedOverride ?? null);
    useEffect(() => {
        setDraft(storedOverride ?? null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storedKey]);

    const policy = resolution?.policy;
    const origins = useMemo(
        () => resolveFieldOrigins(resolution?.chain, scope),
        [resolution?.chain, scope],
    );

    useEffect(() => {
        hasUnsavedBranches.current = false;
    }, [workId, agentId, organizationId]);

    // The textarea is the one control with local text state (a branch list
    // is edited as prose). Seed it from the effective policy once loaded. Every
    // other control of the card saves at once and loads the policy again, which
    // must not take away the branches somebody has typed and not saved.
    useEffect(() => {
        if (!policy || hasUnsavedBranches.current) return;
        setBranchText(formatBranchList(policy.protectedBranches));
    }, [policy]);

    const typeBranches = (text: string) => {
        hasUnsavedBranches.current = true;
        setBranchText(text);
    };

    const persist = async (field: MergePolicyField, next: MergePolicyOverride | null) => {
        setSaving(true);
        setSaveError(null);
        try {
            const result = await onSave(next);
            if (!result.success) {
                setSaveError(result.error ?? t('errors.saveFailed'));
                return;
            }
            setDraft(next);
            if (field === 'protectedBranches') hasUnsavedBranches.current = false;
            // The chain changed — the field this scope just claimed now
            // reports "Set here" instead of its previous owner.
            refresh();
        } catch (err) {
            setSaveError(readableErrorMessage(err, t('errors.saveFailed')));
        } finally {
            setSaving(false);
        }
    };

    const busy = saving || isLoading;
    const methodList = new Intl.ListFormat(locale, { type: 'disjunction' });
    const allowedMethods = methodList.format(policy?.allowedMergeMethods ?? []);

    const originRow = (field: MergePolicyField) => {
        const origin = origins[field];
        const overridden = isOverridden(draft, field);
        return (
            <div className="mt-1 flex items-center gap-2">
                <span
                    className="text-[11px] text-text-muted dark:text-text-muted-dark"
                    data-testid={`${testIdPrefix}-${field}-origin`}
                >
                    {t(`origin.${fieldOriginKey(origin)}`)}
                </span>
                {overridden ? (
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => void persist(field, clearField(draft, field))}
                        className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline disabled:opacity-50"
                        data-testid={`${testIdPrefix}-${field}-reset`}
                    >
                        <RotateCcw className="h-3 w-3" />
                        {t('reset')}
                    </button>
                ) : null}
            </div>
        );
    };

    const booleanRow = (field: 'allowAgentMerge' | 'requireGreenGate' | 'requireHumanApproval') => (
        <div className="flex items-start justify-between gap-4">
            <div>
                <h4 className="text-xs font-medium text-text dark:text-text-dark">
                    {t(`fields.${field}.label`)}
                </h4>
                <p className="text-xs text-text-muted dark:text-text-muted-dark">
                    {t(`fields.${field}.hint`)}
                </p>
                {originRow(field)}
            </div>
            <Switch
                className="mt-0"
                checked={Boolean(policy?.[field])}
                disabled={busy || !policy}
                onChange={(next: boolean) => void persist(field, setField(draft, field, next))}
                data-testid={`${testIdPrefix}-${field}`}
            />
        </div>
    );

    return (
        <div
            className={cn(
                'rounded-lg border overflow-hidden',
                'bg-card dark:bg-card-primary-dark/30',
                'border-card-border dark:border-border-secondary-dark',
            )}
            data-testid={testIdPrefix}
        >
            <div className="px-5 py-3.5 border-b border-card-border dark:border-border-secondary-dark">
                <div className="flex items-center gap-2">
                    <GitMerge className="h-4 w-4 text-primary" />
                    <h3 className="text-sm font-semibold text-text dark:text-text-dark">{title}</h3>
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin text-text-muted" /> : null}
                </div>
                <p className="mt-0.5 text-xs text-text-muted dark:text-text-muted-dark">
                    {subtitle}
                </p>
                <p
                    className="mt-1.5 text-xs font-medium text-text-secondary dark:text-text-secondary-dark"
                    data-testid={`${testIdPrefix}-summary`}
                >
                    {t(`summary.${policySummaryKey(policy)}`, {
                        methods: allowedMethods,
                    })}
                </p>
            </div>

            <div className="px-5 py-4 space-y-4">
                {hasFailed ? (
                    <p
                        className="text-xs text-red-600 dark:text-red-400"
                        data-testid={`${testIdPrefix}-error`}
                    >
                        {t('errors.loadFailed')}
                    </p>
                ) : null}
                {saveError ? (
                    <p
                        className="text-xs text-red-600 dark:text-red-400"
                        data-testid={`${testIdPrefix}-save-error`}
                    >
                        {saveError}
                    </p>
                ) : null}

                {booleanRow('allowAgentMerge')}
                {booleanRow('requireGreenGate')}
                {booleanRow('requireHumanApproval')}

                {/* Allowed merge methods */}
                <div>
                    <h4 className="text-xs font-medium text-text dark:text-text-dark">
                        {t('fields.allowedMergeMethods.label')}
                    </h4>
                    <p className="text-xs text-text-muted dark:text-text-muted-dark">
                        {t('fields.allowedMergeMethods.hint')}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-3">
                        {MERGE_POLICY_UI_METHODS.map((method) => {
                            const checked = Boolean(policy?.allowedMergeMethods.includes(method));
                            return (
                                <label
                                    key={method}
                                    className="inline-flex items-center gap-1.5 text-xs text-text-secondary dark:text-text-secondary-dark"
                                >
                                    <input
                                        type="checkbox"
                                        checked={checked}
                                        disabled={busy || !policy}
                                        onChange={(event) =>
                                            void persist(
                                                'allowedMergeMethods',
                                                setField(
                                                    draft,
                                                    'allowedMergeMethods',
                                                    toggleMergeMethod(
                                                        policy?.allowedMergeMethods ?? [],
                                                        method,
                                                        event.target.checked,
                                                    ),
                                                ),
                                            )
                                        }
                                        data-testid={`${testIdPrefix}-method-${method}`}
                                    />
                                    {method}
                                </label>
                            );
                        })}
                    </div>
                    {originRow('allowedMergeMethods')}
                </div>

                {/* Protected branches */}
                <div>
                    <h4 className="text-xs font-medium text-text dark:text-text-dark">
                        {t('fields.protectedBranches.label')}
                    </h4>
                    <p className="text-xs text-text-muted dark:text-text-muted-dark mb-2">
                        {t('fields.protectedBranches.hint')}
                    </p>
                    <Textarea
                        variant="form"
                        rows={4}
                        value={branchText}
                        disabled={busy || !policy}
                        onChange={(event) => typeBranches(event.target.value)}
                        data-testid={`${testIdPrefix}-protected-branches`}
                    />
                    <div className="mt-2 flex items-center gap-2">
                        <Button
                            type="button"
                            size="sm"
                            disabled={busy || !policy}
                            onClick={() =>
                                void persist(
                                    'protectedBranches',
                                    setField(
                                        draft,
                                        'protectedBranches',
                                        parseBranchList(branchText),
                                    ),
                                )
                            }
                            data-testid={`${testIdPrefix}-protected-branches-save`}
                        >
                            {t('saveBranches')}
                        </Button>
                    </div>
                    {originRow('protectedBranches')}
                </div>
            </div>
        </div>
    );
}
