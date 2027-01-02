'use client';

import { useRouter } from '@/i18n/navigation';
import { useEffect, useState, useTransition } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { toast } from 'sonner';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import {
    Bot,
    CircleStop,
    Clock,
    ListChecks,
    Play,
    RotateCcw,
    ShieldCheck,
    Sparkles,
    Wallet,
    Zap,
} from 'lucide-react';
import { capInputToCents } from '@/components/agents/agent-budget-cap';
import { Button } from '@/components/ui/button';
import {
    cancelWorkBuildRequestAction,
    createWorkBuildRequestAction,
    updateWorkAgentPreferencesAction,
} from '@/app/actions/settings/work-agent';
import type {
    UpdateWorkAgentPreferencesInput,
    WorkBuildRequest,
    WorkAgentPreferences,
    WorkAgentRun,
    WorkAgentRunLog,
} from '@/lib/api/work-agent';
import {
    DEFAULT_ACCOUNT_MONTHLY_CAP_CENTS,
    DEFAULT_AUTOBUILD_THROTTLE,
    DEFAULT_BATCH_SIZE,
    DEFAULT_CADENCE_MINUTES,
    DEFAULT_MISSION_OUTSTANDING_CAP,
    LiveRun,
    NumberField,
    ToggleRow,
    WorkAgentStatusPill,
    formatCadenceMinutes,
    formatCapCents,
    parseCadenceMinutes,
    parseCapCents,
} from '@/components/work-agent';
import { DecimalField } from '@/components/work-agent/decimal-field';
import { MoneyField } from '@/components/work-agent/money-field';
import { AccountRequiredNote } from '@/components/anonymous/AccountRequiredNote';
import { useEditedPreferences } from '@/lib/hooks/use-edited-preferences';
import { useMoneyDraft, type MoneyDraft } from '@/lib/hooks/use-money-draft';
import { useNumberDraft } from '@/lib/hooks/use-number-draft';
import type { FieldNumber } from '@/lib/hooks/use-number-value';
import { useNumbersToSave } from '@/lib/hooks/use-numbers-to-save';
import { useOutsideValue } from '@/lib/hooks/use-outside-value';
import { useStoredState } from '@/lib/hooks/use-stored-state';
import { formatMoneyCents, WITHOUT_EMPTY_CENTS } from '@/lib/utils/money';
import { refreshWhenServerAnswers } from '@/lib/utils/refresh-when-server-answers';
import { shortMoneyText } from '@/lib/utils/typed-money';
import { readableErrorMessage } from '@/lib/readable-error-message';

/** The three budgets go from $0 to $10,000 in steps of a dollar. */
const BUDGET = { minCents: 0, maxCents: 1_000_000, stepCents: 100, textOf: shortMoneyText };

const DEFAULT_BACKOFF_FACTOR = 2;
const BACKOFF_FACTOR = {
    min: 1,
    max: 4,
    step: 0.1,
    staysInside: true,
    isPossible: (value: number) => value >= 1 && value <= 4,
};

interface WorkAgentSettingsProps {
    preferences: WorkAgentPreferences;
    buildRequests: WorkBuildRequest[];
    activeRun: WorkAgentRun | null;
    logs: WorkAgentRunLog[];
    /** The switch for research about the person, in the block for suggested Ideas. */
    ideaResearch?: ReactNode;
}

export function WorkAgentSettings({
    preferences,
    buildRequests,
    activeRun,
    logs,
    ideaResearch,
}: WorkAgentSettingsProps) {
    const t = useTranslations('dashboard.settings.workAgent');
    const format = useFormatter();
    const locale = useLocale();
    const router = useRouter();
    const [isSaving, startSaving] = useTransition();
    const [isSavingAutoGen, startSavingAutoGen] = useTransition();
    const [isSavingAutoBuild, startSavingAutoBuild] = useTransition();
    const [isSavingAutoRetry, startSavingAutoRetry] = useTransition();
    const [isSavingAccountBudget, startSavingAccountBudget] = useTransition();
    const [isCanceling, startCanceling] = useTransition();
    const [isQueueing, startQueueing] = useTransition();
    const {
        edited: localPreferences,
        setStored: setStoredPreferences,
        updatePreference,
        updateGuardrail,
        forgetChanges,
    } = useEditedPreferences(preferences);
    // Security: cap build-request instruction length client-side to prevent oversized
    // payloads from reaching the server action and inflating LLM token budgets.
    const MAX_INSTRUCTION_LENGTH = 10_000;
    const [instruction, setInstruction] = useState('');
    const [dryRun, setDryRun] = useStoredState(preferences.guardrails.dryRunByDefault);

    const numbersToSave = useNumbersToSave();
    const [maxWorksPerRun, setMaxWorksPerRun] = useStoredState<FieldNumber>(
        preferences.guardrails.maxWorksPerRun,
    );
    const [maxItemsPerWork, setMaxItemsPerWork] = useStoredState<FieldNumber>(
        preferences.guardrails.maxItemsPerWork,
    );

    // Phase 4 PR L — local edit state for the four promoted constants.
    // `null` on the API field means "use platform default" — the UI
    // shows the platform default value in the input but tracks whether
    // the user has explicitly overridden it. On save, the override
    // value is sent; if the user wants to clear back to default they
    // hit "Use default" which sends null.
    const [cadenceMinutes, setCadenceMinutes] = useStoredState<FieldNumber>(
        parseCadenceMinutes(preferences.autoGenerateCadence) ?? DEFAULT_CADENCE_MINUTES,
    );
    const [batchSize, setBatchSize] = useStoredState<FieldNumber>(
        preferences.autoGenerateBatchSize ?? DEFAULT_BATCH_SIZE,
    );
    const [autoBuildThrottle, setAutoBuildThrottle] = useStoredState<FieldNumber>(
        preferences.autoBuildThrottlePerDay ?? DEFAULT_AUTOBUILD_THROTTLE,
    );
    const [missionCap, setMissionCap] = useStoredState<FieldNumber>(
        preferences.missionDefaultOutstandingCap ?? DEFAULT_MISSION_OUTSTANDING_CAP,
    );

    // Phase 4 PR EE — auto-retry policy (NOT NULL on the DB side per
    // PR 0.5 — these have hardcoded defaults in the entity, so we
    // just mirror whatever the API returns).
    const [maxAutoRetries, setMaxAutoRetries] = useStoredState<FieldNumber>(
        preferences.maxAutoRetries,
    );
    const [backoffSeconds, setBackoffSeconds] = useStoredState<FieldNumber>(
        preferences.backoffSeconds,
    );
    const backoffFactor = useNumberDraft({
        ...BACKOFF_FACTOR,
        initial: preferences.exponentialBackoffFactor,
    });
    useOutsideValue(preferences.exponentialBackoffFactor, backoffFactor.changeValue);

    const runBudget = useMoneyDraft(capInputToCents, {
        ...BUDGET,
        initialCents: preferences.guardrails.maxBudgetCentsPerRun,
    });
    useOutsideValue(preferences.guardrails.maxBudgetCentsPerRun, runBudget.changeCents);
    const approvalBudget = useMoneyDraft(capInputToCents, {
        ...BUDGET,
        initialCents: preferences.guardrails.requireApprovalAboveBudgetCents,
    });
    useOutsideValue(
        preferences.guardrails.requireApprovalAboveBudgetCents,
        approvalBudget.changeCents,
    );

    // Phase 4 PR EE — account-wide budget. Cap is nullable bigint
    // (string-over-the-wire) — when null the user hasn't set an
    // explicit account-wide guard. `allowOverage` is NOT NULL with
    // default true on the entity side.
    const storedAccountCap =
        parseCapCents(preferences.accountWideMonthlyCapCents) ?? DEFAULT_ACCOUNT_MONTHLY_CAP_CENTS;
    const accountCap = useMoneyDraft(capInputToCents, {
        ...BUDGET,
        initialCents: storedAccountCap,
    });
    useOutsideValue(storedAccountCap, accountCap.changeCents);
    const [accountCapEnabled, setAccountCapEnabled] = useStoredState<boolean>(
        preferences.accountWideMonthlyCapCents !== null,
    );
    const [accountAllowOverage, setAccountAllowOverage] = useStoredState<boolean>(
        preferences.accountWideAllowOverage,
    );

    useEffect(() => {
        const intervalMs = activeRun ? 5_000 : 15_000;
        const refresh = () => router.refresh();
        const interval = window.setInterval(
            () => void refreshWhenServerAnswers(refresh),
            intervalMs,
        );
        return () => window.clearInterval(interval);
    }, [activeRun, router]);

    const askForNumber = (field: string, min: string, max: string) =>
        toast.error(t('toasts.numberNeeded', { field, min, max }));

    /** No answer when the field shows no clear amount. The person is asked for one then. */
    const centsOf = (draft: MoneyDraft, field: string): number | null => {
        const typed = draft.readDraft();
        if (typed.kind === 'amount') return typed.cents;
        if (typed.kind === 'unclear') return null;
        const [min, max] = [BUDGET.minCents, BUDGET.maxCents].map((cents) =>
            formatMoneyCents(cents, 'usd', locale, WITHOUT_EMPTY_CENTS),
        );
        askForNumber(field, min, max);
        return null;
    };

    const typedBackoffFactor = (): number | null => {
        const typed = backoffFactor.readDraft();
        if (typed.kind === 'number') return typed.value;
        if (typed.kind === 'unclear') return null;
        const field = t('fields.exponentialBackoffFactor');
        askForNumber(field, format.number(BACKOFF_FACTOR.min), format.number(BACKOFF_FACTOR.max));
        return null;
    };

    const savePreferences = () => {
        const limits = numbersToSave({
            maxWorksPerRun: {
                label: t('fields.maxWorksPerRun'),
                value: maxWorksPerRun,
                isNeeded: true,
            },
            maxItemsPerWork: {
                label: t('fields.maxItemsPerWork'),
                value: maxItemsPerWork,
                isNeeded: true,
            },
        });
        if (!limits) return;
        const maxBudgetCentsPerRun = centsOf(runBudget, t('fields.maxBudgetPerRun'));
        if (maxBudgetCentsPerRun === null) return;
        const requireApprovalAboveBudgetCents = centsOf(
            approvalBudget,
            t('fields.approvalThreshold'),
        );
        if (requireApprovalAboveBudgetCents === null) return;

        startSaving(async () => {
            try {
                const saved = await updateWorkAgentPreferencesAction({
                    enabled: localPreferences.enabled,
                    autoApproveLowImpact: localPreferences.autoApproveLowImpact,
                    dailySuggestionsEnabled: localPreferences.dailySuggestionsEnabled,
                    ...localPreferences.guardrails,
                    ...limits,
                    maxBudgetCentsPerRun,
                    requireApprovalAboveBudgetCents,
                });
                setStoredPreferences(saved);
                setMaxWorksPerRun(saved.guardrails.maxWorksPerRun);
                setMaxItemsPerWork(saved.guardrails.maxItemsPerWork);
                forgetChanges();
                router.refresh();
                toast.success(t('toasts.settingsSaved'));
            } catch (error) {
                toast.error(readableErrorMessage(error, t('toasts.settingsError')));
            }
        });
    };

    const queueBuildRequest = () => {
        startQueueing(async () => {
            try {
                await createWorkBuildRequestAction({
                    instruction: instruction.trim(),
                    dryRun,
                });
                setInstruction('');
                setDryRun(preferences.guardrails.dryRunByDefault);
                router.refresh();
                toast.success(t('toasts.goalQueued'));
            } catch (error) {
                toast.error(readableErrorMessage(error, t('toasts.goalError')));
            }
        });
    };

    // Phase 4 PR L — section-scoped save handlers. Each section has
    // its own button so the user can adjust + save just the two
    // fields they care about without re-validating the rest of the
    // form. The save sends a tiny PATCH (just the two fields the
    // section owns) — the server PUT endpoint treats unmentioned
    // fields as "leave alone" per PR D's nullable3rd semantics.
    const typedAutoGeneratePrefs = (): UpdateWorkAgentPreferencesInput | null => {
        const typed = numbersToSave({
            cadence: {
                label: t('fields.autoGenerateCadenceMinutes'),
                value: cadenceMinutes,
                isNeeded: true,
            },
            batchSize: {
                label: t('fields.autoGenerateBatchSize'),
                value: batchSize,
                isNeeded: true,
            },
        });
        if (!typed) return null;
        return {
            autoGenerateCadence: formatCadenceMinutes(typed.cadence),
            autoGenerateBatchSize: typed.batchSize,
        };
    };

    const saveAutoGeneratePrefs = (resetToDefault: boolean) => {
        let changes: UpdateWorkAgentPreferencesInput | null = {
            autoGenerateCadence: null,
            autoGenerateBatchSize: null,
        };
        if (!resetToDefault) changes = typedAutoGeneratePrefs();
        if (!changes) return;

        startSavingAutoGen(async () => {
            try {
                const saved = await updateWorkAgentPreferencesAction(changes);
                setStoredPreferences(saved);
                router.refresh();
                // After reset, refresh the displayed values to the new
                // platform-default-driven view.
                if (resetToDefault) {
                    setCadenceMinutes(
                        parseCadenceMinutes(saved.autoGenerateCadence) ?? DEFAULT_CADENCE_MINUTES,
                    );
                    setBatchSize(saved.autoGenerateBatchSize ?? DEFAULT_BATCH_SIZE);
                }
                toast.success(t('toasts.settingsSaved'));
            } catch (error) {
                toast.error(readableErrorMessage(error, t('toasts.settingsError')));
            }
        });
    };

    const typedAutoBuildPrefs = (): UpdateWorkAgentPreferencesInput | null =>
        numbersToSave({
            autoBuildThrottlePerDay: {
                label: t('fields.autoBuildThrottlePerDay'),
                value: autoBuildThrottle,
                isNeeded: true,
            },
            missionDefaultOutstandingCap: {
                label: t('fields.missionDefaultOutstandingCap'),
                value: missionCap,
                isNeeded: true,
            },
        });

    const saveAutoBuildPrefs = (resetToDefault: boolean) => {
        let changes: UpdateWorkAgentPreferencesInput | null = {
            autoBuildThrottlePerDay: null,
            missionDefaultOutstandingCap: null,
        };
        if (!resetToDefault) changes = typedAutoBuildPrefs();
        if (!changes) return;

        startSavingAutoBuild(async () => {
            try {
                const saved = await updateWorkAgentPreferencesAction(changes);
                setStoredPreferences(saved);
                router.refresh();
                if (resetToDefault) {
                    setAutoBuildThrottle(
                        saved.autoBuildThrottlePerDay ?? DEFAULT_AUTOBUILD_THROTTLE,
                    );
                    setMissionCap(
                        saved.missionDefaultOutstandingCap ?? DEFAULT_MISSION_OUTSTANDING_CAP,
                    );
                }
                toast.success(t('toasts.settingsSaved'));
            } catch (error) {
                toast.error(readableErrorMessage(error, t('toasts.settingsError')));
            }
        });
    };

    const typedAutoRetryPrefs = (): UpdateWorkAgentPreferencesInput | null => {
        const typed = numbersToSave({
            maxAutoRetries: {
                label: t('fields.maxAutoRetries'),
                value: maxAutoRetries,
                isNeeded: true,
            },
            backoffSeconds: {
                label: t('fields.backoffSeconds'),
                value: backoffSeconds,
                isNeeded: true,
            },
        });
        if (!typed) return null;
        const exponentialBackoffFactor = typedBackoffFactor();
        if (exponentialBackoffFactor === null) return null;
        return { ...typed, exponentialBackoffFactor };
    };

    const saveAutoRetryPrefs = (resetToDefault: boolean) => {
        // Auto-retry fields are NOT NULL on the DB side, so
        // "Use default" can't send literal null. Instead it
        // snaps each value back to the entity default (PR 0.5
        // seeds: maxAutoRetries=2, backoffSeconds=60,
        // exponentialBackoffFactor=2.0) and sends those.
        let changes: UpdateWorkAgentPreferencesInput | null = {
            maxAutoRetries: 2,
            backoffSeconds: 60,
            exponentialBackoffFactor: DEFAULT_BACKOFF_FACTOR,
        };
        if (!resetToDefault) changes = typedAutoRetryPrefs();
        if (!changes) return;

        startSavingAutoRetry(async () => {
            try {
                const saved = await updateWorkAgentPreferencesAction(changes);
                setStoredPreferences(saved);
                router.refresh();
                if (resetToDefault) {
                    setMaxAutoRetries(saved.maxAutoRetries);
                    setBackoffSeconds(saved.backoffSeconds);
                    backoffFactor.changeValue(saved.exponentialBackoffFactor);
                }
                toast.success(t('toasts.settingsSaved'));
            } catch (error) {
                toast.error(readableErrorMessage(error, t('toasts.settingsError')));
            }
        });
    };

    /** The cap to save: `null` for no cap, no answer when the field shows no clear amount. */
    const typedAccountCap = (): string | null | undefined => {
        if (!accountCapEnabled) return null;
        const cents = centsOf(accountCap, t('fields.accountWideMonthlyCap'));
        if (cents === null) return undefined;
        return formatCapCents(cents);
    };

    const saveAccountBudgetPrefs = (resetToDefault: boolean) => {
        let accountWideMonthlyCapCents: string | null | undefined = null;
        if (!resetToDefault) accountWideMonthlyCapCents = typedAccountCap();
        if (accountWideMonthlyCapCents === undefined) return;

        startSavingAccountBudget(async () => {
            try {
                // Cap: nullable. Either user enabled it (send the cents-
                // as-string) or they want no cap (send literal null —
                // server's nullable3rd treats that as "clear override").
                // The reset-to-default path also nulls the cap AND
                // restores allowOverage to its entity default (true).
                const saved = await updateWorkAgentPreferencesAction(
                    resetToDefault
                        ? {
                              accountWideMonthlyCapCents,
                              accountWideAllowOverage: true,
                          }
                        : {
                              accountWideMonthlyCapCents,
                              accountWideAllowOverage: accountAllowOverage,
                          },
                );
                setStoredPreferences(saved);
                router.refresh();
                if (resetToDefault) {
                    setAccountCapEnabled(saved.accountWideMonthlyCapCents !== null);
                    accountCap.changeCents(
                        parseCapCents(saved.accountWideMonthlyCapCents) ??
                            DEFAULT_ACCOUNT_MONTHLY_CAP_CENTS,
                    );
                    setAccountAllowOverage(saved.accountWideAllowOverage);
                }
                toast.success(t('toasts.settingsSaved'));
            } catch (error) {
                toast.error(readableErrorMessage(error, t('toasts.settingsError')));
            }
        });
    };

    const cancelBuildRequest = (buildRequestId: string) => {
        startCanceling(async () => {
            try {
                await cancelWorkBuildRequestAction(buildRequestId);
                router.refresh();
                toast.success(t('toasts.goalCanceled'));
            } catch (error) {
                toast.error(readableErrorMessage(error, t('toasts.cancelError')));
            }
        });
    };

    return (
        <div className="space-y-4">
            <section className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark overflow-hidden">
                <div className="p-5">
                    <Header
                        icon={Bot}
                        title={t('sections.agent.title')}
                        description={t('sections.agent.description')}
                    />

                    <div className="ps-11 grid gap-4 @3xl/main:grid-cols-2">
                        <ToggleRow
                            label={t('fields.enabled')}
                            checked={localPreferences.enabled}
                            onChange={(checked) => updatePreference('enabled', checked)}
                        />
                        <ToggleRow
                            label={t('fields.autoApproveLowImpact')}
                            checked={localPreferences.autoApproveLowImpact}
                            onChange={(checked) =>
                                updatePreference('autoApproveLowImpact', checked)
                            }
                        />
                        <ToggleRow
                            label={t('fields.dailySuggestions')}
                            checked={localPreferences.dailySuggestionsEnabled}
                            onChange={(checked) =>
                                updatePreference('dailySuggestionsEnabled', checked)
                            }
                        />
                        <ToggleRow
                            label={t('fields.dryRunByDefault')}
                            checked={localPreferences.guardrails.dryRunByDefault}
                            onChange={(checked) => updateGuardrail('dryRunByDefault', checked)}
                        />
                    </div>
                </div>
            </section>

            <section className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark overflow-hidden">
                <div className="p-5">
                    <Header
                        icon={ShieldCheck}
                        title={t('sections.guardrails.title')}
                        description={t('sections.guardrails.description')}
                    />

                    <div className="ps-11 grid gap-3 @3xl/main:grid-cols-2">
                        <NumberField
                            label={t('fields.maxWorksPerRun')}
                            value={maxWorksPerRun}
                            min={1}
                            max={25}
                            onChange={setMaxWorksPerRun}
                        />
                        <NumberField
                            label={t('fields.maxItemsPerWork')}
                            value={maxItemsPerWork}
                            min={1}
                            max={500}
                            onChange={setMaxItemsPerWork}
                        />
                        <MoneyField label={t('fields.maxBudgetPerRun')} draft={runBudget} />
                        <MoneyField label={t('fields.approvalThreshold')} draft={approvalBudget} />
                        <ToggleRow
                            label={t('fields.confirmBeforeCreate')}
                            checked={localPreferences.guardrails.requireApprovalBeforeCreate}
                            onChange={(checked) =>
                                updateGuardrail('requireApprovalBeforeCreate', checked)
                            }
                        />
                        <ToggleRow
                            label={t('fields.confirmBeforeDelete')}
                            checked={localPreferences.guardrails.requireApprovalBeforeDelete}
                            onChange={(checked) =>
                                updateGuardrail('requireApprovalBeforeDelete', checked)
                            }
                        />
                    </div>

                    <div className="ps-11 pt-4">
                        <Button size="sm" onClick={savePreferences} disabled={isSaving}>
                            {t('actions.saveSettings')}
                        </Button>
                    </div>
                </div>
            </section>

            <section
                id="auto-generate-ideas"
                className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark overflow-hidden scroll-mt-24"
            >
                <div className="p-5">
                    <Header
                        icon={Sparkles}
                        title={t('sections.autoGenerateIdeas.title')}
                        description={t('sections.autoGenerateIdeas.description')}
                    />

                    <AccountRequiredNote action="schedule" className="ms-11 mb-4" />

                    <div className="ps-11 grid gap-3 @3xl/main:grid-cols-2">
                        <NumberField
                            label={t('fields.autoGenerateCadenceMinutes')}
                            value={cadenceMinutes}
                            min={1}
                            max={1440}
                            onChange={setCadenceMinutes}
                        />
                        <NumberField
                            label={t('fields.autoGenerateBatchSize')}
                            value={batchSize}
                            min={1}
                            max={20}
                            onChange={setBatchSize}
                        />
                    </div>

                    <div className="ps-11 pt-4 flex flex-wrap items-center gap-2">
                        <Button
                            size="sm"
                            onClick={() => saveAutoGeneratePrefs(false)}
                            disabled={isSavingAutoGen}
                        >
                            {t('actions.saveSection')}
                        </Button>
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => saveAutoGeneratePrefs(true)}
                            disabled={isSavingAutoGen}
                        >
                            {t('actions.useDefault')}
                        </Button>
                    </div>

                    {ideaResearch && (
                        <div
                            id="idea-research"
                            className="ms-11 mt-5 border-t border-border/60 pt-5 scroll-mt-24 dark:border-border-dark/60"
                        >
                            {ideaResearch}
                        </div>
                    )}
                </div>
            </section>

            <section
                id="auto-build-works"
                className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark overflow-hidden scroll-mt-24"
            >
                <div className="p-5">
                    <Header
                        icon={Zap}
                        title={t('sections.autoBuildWorks.title')}
                        description={t('sections.autoBuildWorks.description')}
                    />

                    <div className="ps-11 grid gap-3 @3xl/main:grid-cols-2">
                        <NumberField
                            label={t('fields.autoBuildThrottlePerDay')}
                            value={autoBuildThrottle}
                            min={0}
                            max={1000}
                            onChange={setAutoBuildThrottle}
                        />
                        <NumberField
                            label={t('fields.missionDefaultOutstandingCap')}
                            value={missionCap}
                            min={-1}
                            max={1000}
                            onChange={setMissionCap}
                        />
                    </div>

                    <div className="ps-11 pt-4 flex flex-wrap items-center gap-2">
                        <Button
                            size="sm"
                            onClick={() => saveAutoBuildPrefs(false)}
                            disabled={isSavingAutoBuild}
                        >
                            {t('actions.saveSection')}
                        </Button>
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => saveAutoBuildPrefs(true)}
                            disabled={isSavingAutoBuild}
                        >
                            {t('actions.useDefault')}
                        </Button>
                    </div>
                </div>
            </section>

            <section
                id="auto-retry"
                className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark overflow-hidden scroll-mt-24"
            >
                <div className="p-5">
                    <Header
                        icon={RotateCcw}
                        title={t('sections.autoRetry.title')}
                        description={t('sections.autoRetry.description')}
                    />

                    <div className="ps-11 grid gap-3 @3xl/main:grid-cols-3">
                        <NumberField
                            label={t('fields.maxAutoRetries')}
                            value={maxAutoRetries}
                            min={0}
                            max={5}
                            onChange={setMaxAutoRetries}
                        />
                        <NumberField
                            label={t('fields.backoffSeconds')}
                            value={backoffSeconds}
                            min={10}
                            max={3600}
                            onChange={setBackoffSeconds}
                        />
                        <DecimalField
                            label={t('fields.exponentialBackoffFactor')}
                            draft={backoffFactor}
                        />
                    </div>

                    <div className="ps-11 pt-4 flex flex-wrap items-center gap-2">
                        <Button
                            size="sm"
                            onClick={() => saveAutoRetryPrefs(false)}
                            disabled={isSavingAutoRetry}
                        >
                            {t('actions.saveSection')}
                        </Button>
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => saveAutoRetryPrefs(true)}
                            disabled={isSavingAutoRetry}
                        >
                            {t('actions.useDefault')}
                        </Button>
                    </div>
                </div>
            </section>

            <section
                id="account-budgets"
                className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark overflow-hidden scroll-mt-24"
            >
                <div className="p-5">
                    <Header
                        icon={Wallet}
                        title={t('sections.accountBudgets.title')}
                        description={t('sections.accountBudgets.description')}
                    />

                    <div className="ps-11 grid gap-3">
                        <ToggleRow
                            label={t('fields.accountWideCapEnabled')}
                            checked={accountCapEnabled}
                            onChange={setAccountCapEnabled}
                        />
                        {accountCapEnabled && (
                            <div className="grid gap-3 @3xl/main:grid-cols-2">
                                <MoneyField
                                    label={t('fields.accountWideMonthlyCap')}
                                    draft={accountCap}
                                />
                            </div>
                        )}
                        <ToggleRow
                            label={t('fields.accountWideAllowOverage')}
                            checked={accountAllowOverage}
                            onChange={setAccountAllowOverage}
                        />
                    </div>

                    <div className="ps-11 pt-4 flex flex-wrap items-center gap-2">
                        <Button
                            size="sm"
                            onClick={() => saveAccountBudgetPrefs(false)}
                            disabled={isSavingAccountBudget}
                        >
                            {t('actions.saveSection')}
                        </Button>
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => saveAccountBudgetPrefs(true)}
                            disabled={isSavingAccountBudget}
                        >
                            {t('actions.useDefault')}
                        </Button>
                    </div>
                </div>
            </section>

            <section className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark overflow-hidden">
                <div className="p-5">
                    <Header
                        icon={Play}
                        title={t('sections.queue.title')}
                        description={t('sections.queue.description')}
                    />

                    <div className="ps-11 space-y-3">
                        <textarea
                            value={instruction}
                            onChange={(event) => setInstruction(event.target.value)}
                            rows={4}
                            placeholder={t('queue.placeholder')}
                            maxLength={MAX_INSTRUCTION_LENGTH}
                            className="w-full rounded-lg border border-border dark:border-border-dark bg-background dark:bg-background-dark px-3 py-2 text-sm text-text dark:text-text-dark outline-none focus:ring-2 focus:ring-primary/25"
                        />
                        <p className="text-xs text-text-muted dark:text-text-muted-dark text-end">
                            <bdi dir="ltr">
                                {format.number(instruction.length)} /{' '}
                                {format.number(MAX_INSTRUCTION_LENGTH)}
                            </bdi>
                        </p>
                        <div className="flex flex-col gap-3 @3xl/main:flex-row @3xl/main:items-center @3xl/main:justify-between">
                            <ToggleRow
                                label={t('fields.dryRunThisGoal')}
                                checked={dryRun}
                                onChange={setDryRun}
                            />
                            <Button
                                size="sm"
                                className="gap-1.5"
                                onClick={queueBuildRequest}
                                disabled={
                                    isQueueing ||
                                    !localPreferences.enabled ||
                                    instruction.trim().length < 10 ||
                                    instruction.length > MAX_INSTRUCTION_LENGTH
                                }
                            >
                                <Play className="w-3.5 h-3.5" />
                                {t('actions.preparePlan')}
                            </Button>
                        </div>
                    </div>
                </div>
            </section>

            <div className="grid gap-4 @5xl/main:grid-cols-2">
                <section className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark overflow-hidden">
                    <div className="p-5">
                        <Header
                            icon={Clock}
                            title={t('sections.liveRun.title')}
                            description={t('sections.liveRun.description')}
                        />
                        <div className="ps-11 space-y-3">
                            <LiveRun
                                activeRun={activeRun}
                                logs={logs}
                                labels={{
                                    worksMetric: t('metrics.works'),
                                    itemsMetric: t('metrics.items'),
                                    emptyWaitingForUpdate: t('empty.waitingForUpdate'),
                                    emptyNoActiveRun: t('empty.noActiveRun'),
                                }}
                            />
                        </div>
                    </div>
                </section>

                <section className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark overflow-hidden">
                    <div className="p-5">
                        <Header
                            icon={ListChecks}
                            title={t('sections.recentGoals.title')}
                            description={t('sections.recentGoals.description')}
                        />
                        <div className="ps-11 space-y-3">
                            {buildRequests.length === 0 ? (
                                <p className="text-sm text-text-muted dark:text-text-muted-dark">
                                    {t('empty.noGoals')}
                                </p>
                            ) : (
                                buildRequests.map((buildRequest) => (
                                    <div
                                        key={buildRequest.id}
                                        className="rounded-lg border border-border/60 dark:border-border-dark/60 p-3"
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <p className="text-sm text-text dark:text-text-dark leading-relaxed">
                                                {buildRequest.instruction}
                                            </p>
                                            <WorkAgentStatusPill status={buildRequest.status} />
                                        </div>
                                        <div className="mt-3 flex items-center justify-between gap-3">
                                            <span className="text-xs text-text-muted dark:text-text-muted-dark">
                                                {buildRequest.dryRun
                                                    ? t('labels.dryRun')
                                                    : t('labels.liveRun')}
                                            </span>
                                            {[
                                                'pending',
                                                'planning',
                                                'waiting-for-approval',
                                                'running',
                                            ].includes(buildRequest.status) && (
                                                <Button
                                                    type="button"
                                                    variant="secondary"
                                                    size="sm"
                                                    className="h-7 px-2 text-xs gap-1"
                                                    onClick={() =>
                                                        cancelBuildRequest(buildRequest.id)
                                                    }
                                                    disabled={isCanceling}
                                                >
                                                    <CircleStop className="w-3 h-3" />
                                                    {t('actions.stop')}
                                                </Button>
                                            )}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </section>
            </div>
        </div>
    );
}

function Header({
    icon: Icon,
    title,
    description,
}: {
    icon: ComponentType<{ className?: string }>;
    title: string;
    description: string;
}) {
    return (
        <div className="flex items-start gap-3.5 mb-5">
            <div className="w-8 h-8 rounded-lg bg-surface-secondary dark:bg-surface-secondary-dark border border-border/60 dark:border-border-dark/60 flex items-center justify-center shrink-0">
                <Icon className="w-3.5 h-3.5 text-text-secondary dark:text-text-secondary-dark" />
            </div>
            <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold text-text dark:text-text-dark leading-snug">
                    {title}
                </h2>
                <p className="text-xs text-text-muted dark:text-text-muted-dark leading-relaxed mt-0.5">
                    {description}
                </p>
            </div>
        </div>
    );
}
