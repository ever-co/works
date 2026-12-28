'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type {
    LadderedActionCategory,
    ReadinessDto,
    ResolvedLadder,
    ResolvedLadderEntry,
    TrustRung,
} from '@ever-works/contracts';
import { revertSafetyRungAction, setSafetyRungAction } from '@/app/actions/settings/safety';
import { Button } from '@/components/ui/button';
import {
    canGoBackToStart,
    isNeverAvailable,
    isNotEnforcedYet,
    isStillGranted,
    readinessOf,
    workspaceChoice,
} from './ladder.shared';
import { LadderGrid } from './LadderGrid';
import { LadderRefusalNote, type RefusedRungChoice } from './LadderRefusalNote';
import { PromoteDialog } from './PromoteDialog';
import { RungDialog } from './RungDialog';
import { useRungChange } from './use-rung-change';
import { useSafetyNames } from './use-safety-names';

interface RowNote {
    category: LadderedActionCategory;
    choice: RefusedRungChoice;
}

interface Promotion {
    entry: ResolvedLadderEntry;
    rung: TrustRung;
}

/**
 * The workspace's trust ladder. Down goes at once, up goes one rung at a time and asks first;
 * the API holds the same rules and has the last word.
 */
export function TrustLadderTable({
    ladder: loaded,
    readiness,
    workspaceScopeId,
    canEdit,
}: {
    ladder: ResolvedLadder;
    readiness: ReadinessDto[] | null;
    workspaceScopeId: string;
    canEdit: boolean;
}) {
    const t = useTranslations('dashboard.settings.safety');
    const { ladder, busyCategory, change } = useRungChange(loaded);
    const [note, setNote] = useState<RowNote | null>(null);
    const [promotion, setPromotion] = useState<Promotion | null>(null);
    const [goingBack, setGoingBack] = useState<ResolvedLadderEntry | null>(null);

    const isLocked = !canEdit || ladder.safeMode;
    const isSaving = busyCategory !== null;

    const setRung = (category: LadderedActionCategory, rung: TrustRung) =>
        change(category, () =>
            setSafetyRungAction({
                scopeType: 'workspace',
                scopeId: workspaceScopeId,
                category,
                rung,
            }),
        );

    const choose = (entry: ResolvedLadderEntry, rung: TrustRung) => {
        setNote(null);
        const choice = workspaceChoice(entry, rung);
        if (choice.kind === 'none') return;
        if (choice.kind === 'set') {
            void setRung(entry.category, choice.rung);
            return;
        }
        if (choice.kind === 'promote') {
            setPromotion({ entry, rung: choice.rung });
            return;
        }
        setNote({ category: entry.category, choice });
    };

    const promote = async () => {
        if (!promotion) return;
        const isSaved = await setRung(promotion.entry.category, promotion.rung);
        if (isSaved) setPromotion(null);
    };

    const goBack = async () => {
        const grantId = goingBack?.grantId;
        if (!goingBack || !grantId) return;
        const isSaved = await change(goingBack.category, () => revertSafetyRungAction(grantId));
        if (isSaved) setGoingBack(null);
    };

    return (
        <>
            <LadderGrid
                ladder={ladder}
                label={t('ladder.title')}
                disabled={isLocked || isSaving}
                busyCategory={busyCategory}
                onChoose={choose}
                renderStatus={(entry) => (
                    <WorkspaceRungStatus
                        entry={entry}
                        readiness={readinessOf(readiness, entry.category)}
                        locked={isLocked}
                        disabled={isSaving}
                        onChoose={(rung) => choose(entry, rung)}
                        onGoBack={() => setGoingBack(entry)}
                    />
                )}
                renderNote={(entry) =>
                    note?.category === entry.category && (
                        <LadderRefusalNote
                            choice={note.choice}
                            onMoveTo={(rung) => choose(entry, rung)}
                        />
                    )
                }
            />
            {promotion && (
                <PromoteDialog
                    entry={promotion.entry}
                    rung={promotion.rung}
                    readiness={readinessOf(readiness, promotion.entry.category)}
                    saving={isSaving}
                    onConfirm={() => void promote()}
                    onCancel={() => setPromotion(null)}
                />
            )}
            {goingBack && isStillGranted(ladder, goingBack) && (
                <GoBackDialog
                    entry={goingBack}
                    saving={isSaving}
                    onConfirm={() => void goBack()}
                    onCancel={() => setGoingBack(null)}
                />
            )}
        </>
    );
}

function WorkspaceRungStatus({
    entry,
    readiness,
    locked,
    disabled,
    onChoose,
    onGoBack,
}: {
    entry: ResolvedLadderEntry;
    readiness: ReadinessDto | null;
    locked: boolean;
    disabled: boolean;
    onChoose: (rung: TrustRung) => void;
    onGoBack: () => void;
}) {
    const t = useTranslations('dashboard.settings.safety.ladder');
    const names = useSafetyNames();
    const notEnforcedYet = isNotEnforcedYet(entry);
    const readyRung = readiness?.ready ? readiness.nextRung : null;
    const canGoBack = canGoBackToStart(entry);

    const status = (): string => {
        if (isNeverAvailable(entry)) return t('statusNever');
        if (notEnforcedYet) return t('statusStarting');
        if (entry.decidedBy === 'workspace') return t('statusWorkspace');
        return t('statusDefault');
    };

    return (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-muted dark:text-text-muted-dark">
            <span>{status()}</span>
            {!locked && notEnforcedYet && (
                <Button
                    size="sm"
                    variant="ghost"
                    className="border border-border dark:border-border-dark"
                    disabled={disabled}
                    onClick={() => onChoose(entry.rung)}
                    data-testid={`enforce-${entry.category}`}
                >
                    {t('enforce', { rung: names.rung(entry.rung) })}
                </Button>
            )}
            {!locked && canGoBack && (
                <button
                    type="button"
                    disabled={disabled}
                    onClick={onGoBack}
                    data-testid={`go-back-${entry.category}`}
                    className="cursor-pointer text-start underline underline-offset-2 hover:text-text dark:hover:text-text-dark"
                >
                    {t('goBack')}
                </button>
            )}
            {!locked && readyRung && (
                <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onChoose(readyRung)}
                    data-testid={`ready-${entry.category}`}
                    className="cursor-pointer rounded-full bg-success/10 px-2 py-0.5 text-start text-success"
                >
                    {t('ready')}
                </button>
            )}
        </div>
    );
}

function GoBackDialog({
    entry,
    saving,
    onConfirm,
    onCancel,
}: {
    entry: ResolvedLadderEntry;
    saving: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}) {
    const t = useTranslations('dashboard.settings.safety.goBack');
    const names = useSafetyNames();
    const name = names.category(entry.category);

    return (
        <RungDialog
            title={t('title', { category: name })}
            confirmLabel={t('confirm')}
            nameToType={name}
            saving={saving}
            onConfirm={onConfirm}
            onCancel={onCancel}
        >
            <p>{t('body', { rung: names.rung(entry.defaultRung) })}</p>
        </RungDialog>
    );
}
