'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, RotateCcw, Wrench } from 'lucide-react';
import {
    changeToolAccessAction,
    clearToolAccessAction,
    getToolAccessAction,
    setToolAccessLevelAction,
} from '@/app/actions/tool-access';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
    blocksSomething,
    hasOwnRules,
    type ToolAccessChange,
    type ToolAccessResult,
    type ToolAccessTarget,
    type ToolAccessView,
} from '@/lib/tool-access';
import { ToolAccessLevels } from './ToolAccessLevels';
import { ToolAccessList } from './ToolAccessList';
import { ToolAccessRules } from './ToolAccessRules';

export interface ToolAccessCardProps extends ToolAccessTarget {
    title: string;
    subtitle: string;
    testIdPrefix: string;
}

const NOT_SAVED: ToolAccessResult = { success: false, reason: 'failed' };

/**
 * Tool access of a Work or an Organization: one rule for every Agent below it,
 * instead of the same switch on each Agent. A level can only block. What a
 * level above blocks stays blocked, so that switch is locked and says who
 * decided.
 *
 * Nothing is optimistic: a switch moves when the server has answered with the
 * stored rules, because "blocked" has to be true.
 */
export function ToolAccessCard({
    scopeType,
    scopeId,
    title,
    subtitle,
    testIdPrefix,
}: ToolAccessCardProps) {
    const t = useTranslations('dashboard.toolAccessCard');
    const [view, setView] = useState<ToolAccessView | null>(null);
    const [hasLoadFailed, setHasLoadFailed] = useState(false);
    const [hasSaveFailed, setHasSaveFailed] = useState(false);
    const [isBusy, setIsBusy] = useState(true);
    const [isClearing, setIsClearing] = useState(false);
    const latestRead = useRef(0);

    const load = useCallback(async () => {
        latestRead.current += 1;
        const thisRead = latestRead.current;
        setIsBusy(true);
        setHasLoadFailed(false);
        const result = await getToolAccessAction({ scopeType, scopeId }).catch(() => NOT_SAVED);
        if (thisRead !== latestRead.current) return;
        const loaded = result.success ? result.view : null;
        setView(loaded);
        setHasLoadFailed(loaded === null);
        setIsBusy(false);
    }, [scopeType, scopeId]);

    useEffect(() => {
        void load();
    }, [load]);

    const save = async (
        write: (target: ToolAccessTarget) => Promise<ToolAccessResult>,
    ): Promise<ToolAccessResult> => {
        if (isBusy) return NOT_SAVED;
        setIsBusy(true);
        setHasSaveFailed(false);
        const result = await write({ scopeType, scopeId }).catch(() => NOT_SAVED);
        setIsBusy(false);
        if (result.success) {
            setView(result.view);
            setHasLoadFailed(result.view === null);
        } else {
            setHasSaveFailed(result.reason === 'failed');
        }
        return result;
    };

    const change = async (next: ToolAccessChange): Promise<boolean> => {
        const result = await save((target) => changeToolAccessAction(target, next));
        return result.success;
    };

    const clear = async () => {
        await save(clearToolAccessAction);
        setIsClearing(false);
    };

    const canClear = view !== null && hasOwnRules(view.access.grantRow);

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
                    <Wrench className="h-4 w-4 text-primary" />
                    <h3 className="text-sm font-semibold text-text dark:text-text-dark">{title}</h3>
                    {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin text-text-muted" />}
                </div>
                <p className="mt-0.5 text-xs text-text-muted dark:text-text-muted-dark">
                    {subtitle}
                </p>
                <ToolAccessSummary view={view} hasFailed={hasLoadFailed} testId={testIdPrefix} />
            </div>

            <div className="px-5 py-4 space-y-5">
                {hasLoadFailed && (
                    <div role="alert" className="flex flex-wrap items-center gap-3">
                        <p className="text-xs text-red-600 dark:text-red-400">
                            {t('errors.loadFailed')}
                        </p>
                        <Button type="button" size="sm" disabled={isBusy} onClick={load}>
                            {t('errors.tryAgain')}
                        </Button>
                    </div>
                )}
                {hasSaveFailed && (
                    <p
                        role="alert"
                        className="text-xs text-red-600 dark:text-red-400"
                        data-testid={`${testIdPrefix}-save-error`}
                    >
                        {t('errors.saveFailed')}
                    </p>
                )}

                {view && (
                    <>
                        <ToolAccessList
                            access={view.access}
                            isBusy={isBusy}
                            onChange={change}
                            testIdPrefix={testIdPrefix}
                        />
                        <ToolAccessRules
                            access={view.access}
                            isBusy={isBusy}
                            onChange={change}
                            testIdPrefix={testIdPrefix}
                        />
                        <ToolAccessLevels
                            rows={view.levels}
                            isBusy={isBusy}
                            onChoose={(providerId, preset) =>
                                save((target) =>
                                    setToolAccessLevelAction(target, providerId, preset),
                                )
                            }
                        />
                        <p className="text-[11px] text-text-muted dark:text-text-muted-dark">
                            {t('appliesNext')}
                        </p>
                    </>
                )}

                {canClear && !isClearing && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => setIsClearing(true)}
                        className="gap-1.5"
                        data-testid={`${testIdPrefix}-clear`}
                    >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t('clear.button')}
                    </Button>
                )}
                {canClear && isClearing && (
                    <div className="space-y-2">
                        <p role="status" className="text-xs text-text dark:text-text-dark">
                            {t('clear.question')}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                            <Button
                                type="button"
                                variant="danger"
                                size="sm"
                                disabled={isBusy}
                                onClick={clear}
                                data-testid={`${testIdPrefix}-clear-confirm`}
                            >
                                {t('clear.confirm')}
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={isBusy}
                                onClick={() => setIsClearing(false)}
                            >
                                {t('clear.cancel')}
                            </Button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

interface ToolAccessSummaryProps {
    view: ToolAccessView | null;
    hasFailed: boolean;
    testId: string;
}

function ToolAccessSummary({ view, hasFailed, testId }: ToolAccessSummaryProps) {
    const t = useTranslations('dashboard.toolAccessCard.summary');
    if (hasFailed) return null;

    const summary = () => {
        if (!view) return t('loading');
        if (!blocksSomething(view.access)) return t('none');
        const total = view.access.tools.length;
        const blocked = view.access.tools.filter((tool) => !tool.decision.allowed).length;
        return t('blocked', { blocked, total });
    };

    return (
        <p
            className="mt-1.5 text-xs font-medium text-text-secondary dark:text-text-secondary-dark"
            data-testid={`${testId}-summary`}
        >
            {summary()}
        </p>
    );
}
