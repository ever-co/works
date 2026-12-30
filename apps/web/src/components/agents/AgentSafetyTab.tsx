'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type {
    LadderedActionCategory,
    ResolvedLadder,
    ResolvedLadderEntry,
    TrustRung,
} from '@ever-works/contracts';
import { revertSafetyRungAction, setSafetyRungAction } from '@/app/actions/settings/safety';
import {
    AGENT_CELL_STATES,
    agentCellState,
    agentChoice,
    countSetHere,
    isFreeWithoutOwnRung,
    isSetHere,
    type AgentRungChoice,
} from '@/components/safety/agent-ladder.shared';
import {
    isNeverAvailable,
    isNotEnforcedYet,
    isStillGranted,
} from '@/components/safety/ladder.shared';
import { LadderGrid } from '@/components/safety/LadderGrid';
import { LadderNote } from '@/components/safety/LadderNote';
import { RungDialog } from '@/components/safety/RungDialog';
import { AGENT_GUARDRAILS_ANCHOR, TRUST_LADDER_ANCHOR } from '@/components/safety/safety-anchors';
import { useRungChange } from '@/components/safety/use-rung-change';
import { useSafetyNames } from '@/components/safety/use-safety-names';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';

const WORKSPACE_LADDER_HREF = `${ROUTES.DASHBOARD_SETTINGS_SAFETY}#${TRUST_LADDER_ANCHOR}`;
const LINK = 'text-primary underline-offset-2 hover:underline';

type RefusedAgentChoice = Extract<AgentRungChoice, { kind: 'narrowOnly' | 'ceiling' | 'money' }>;

interface RowNote {
    category: LadderedActionCategory;
    kind: RefusedAgentChoice['kind'];
}

/**
 * What one agent may do on its own. Its ladder starts from the workspace's and only goes down:
 * the way up is to take the agent's own rung back, or to change the workspace ladder.
 */
export function AgentSafetyTab({
    agentId,
    agentName,
    ladder: loaded,
    workspaceLadder,
    canEdit,
}: {
    agentId: string;
    agentName: string;
    ladder: ResolvedLadder;
    workspaceLadder: ResolvedLadder;
    canEdit: boolean;
}) {
    const t = useTranslations('dashboard.agentsPage.safetyTab');
    const { ladder, busyCategory, change } = useRungChange(loaded);
    const [note, setNote] = useState<RowNote | null>(null);
    const [reverting, setReverting] = useState<ResolvedLadderEntry | null>(null);

    const isLocked = !canEdit || ladder.safeMode;
    const isSaving = busyCategory !== null;

    const narrow = (category: LadderedActionCategory, rung: TrustRung) =>
        change(category, () =>
            setSafetyRungAction({ scopeType: 'agent', scopeId: agentId, category, rung }),
        );

    const choose = (entry: ResolvedLadderEntry, rung: TrustRung) => {
        setNote(null);
        const choice = agentChoice(entry, rung);
        if (choice.kind === 'none') return;
        if (choice.kind === 'narrow') {
            void narrow(entry.category, choice.rung);
            return;
        }
        setNote({ category: entry.category, kind: choice.kind });
    };

    const revert = async () => {
        const grantId = reverting?.grantId;
        if (!reverting || !grantId) return;
        setNote(null);
        const isSaved = await change(reverting.category, () =>
            revertSafetyRungAction(grantId, agentId),
        );
        if (isSaved) setReverting(null);
    };

    return (
        <div className="space-y-3">
            <p
                className="text-xs text-text-muted dark:text-text-muted-dark"
                data-testid="agent-safety-count"
            >
                {t('count', { count: countSetHere(ladder), total: ladder.entries.length })}
            </p>
            <LadderGrid
                ladder={ladder}
                label={t('title', { agent: agentName })}
                disabled={isLocked || isSaving}
                busyCategory={busyCategory}
                states={AGENT_CELL_STATES}
                stateOf={agentCellState}
                onChoose={choose}
                renderStatus={(entry) => (
                    <AgentRungStatus
                        entry={entry}
                        locked={isLocked}
                        disabled={isSaving}
                        onHold={() => choose(entry, entry.rung)}
                        onRevert={() => setReverting(entry)}
                    />
                )}
                renderNote={(entry) =>
                    note?.category === entry.category && (
                        <AgentRungNote
                            kind={note.kind}
                            agentName={agentName}
                            isSetHere={isSetHere(entry)}
                        />
                    )
                }
            />
            {reverting && isStillGranted(ladder, reverting) && (
                <RevertDialog
                    entry={reverting}
                    agentName={agentName}
                    isFreeAfterwards={isFreeWithoutOwnRung(workspaceLadder, reverting.category)}
                    saving={isSaving}
                    onConfirm={() => void revert()}
                    onCancel={() => setReverting(null)}
                />
            )}
        </div>
    );
}

function AgentRungStatus({
    entry,
    locked,
    disabled,
    onHold,
    onRevert,
}: {
    entry: ResolvedLadderEntry;
    locked: boolean;
    disabled: boolean;
    onHold: () => void;
    onRevert: () => void;
}) {
    const t = useTranslations('dashboard.agentsPage.safetyTab');
    const tLadder = useTranslations('dashboard.settings.safety.ladder');
    const names = useSafetyNames();
    const notEnforcedYet = isNotEnforcedYet(entry);
    const canRevert = isSetHere(entry) && !isNeverAvailable(entry);

    const status = (): string => {
        if (isNeverAvailable(entry)) return tLadder('statusNever');
        if (notEnforcedYet) return tLadder('statusStarting');
        if (entry.decidedBy === 'workspace') return tLadder('statusWorkspace');
        if (!isSetHere(entry)) return tLadder('statusDefault');
        if (entry.workspaceRung === null) return t('setHere');
        if (entry.workspaceRung === entry.rung) return t('setHere');
        return t('narrowed', { rung: names.rung(entry.workspaceRung) });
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
                    onClick={onHold}
                    data-testid={`hold-${entry.category}`}
                >
                    {t('hold', { rung: names.rung(entry.rung) })}
                </Button>
            )}
            {!locked && canRevert && (
                <button
                    type="button"
                    disabled={disabled}
                    onClick={onRevert}
                    data-testid={`revert-${entry.category}`}
                    className="cursor-pointer text-start underline underline-offset-2 hover:text-text dark:hover:text-text-dark"
                >
                    {t('goBack')}
                </button>
            )}
        </div>
    );
}

function AgentRungNote({
    kind,
    agentName,
    isSetHere: hasOwnRung,
}: {
    kind: RefusedAgentChoice['kind'];
    agentName: string;
    isSetHere: boolean;
}) {
    const t = useTranslations('dashboard.agentsPage.safetyTab');
    const tRefuse = useTranslations('dashboard.settings.safety.refuse');

    if (kind !== 'narrowOnly') {
        return <LadderNote sentence={tRefuse(kind)} testId={`agent-ladder-note-${kind}`} />;
    }
    if (hasOwnRung) {
        return (
            <LadderNote
                sentence={t('goBackFirst', { agent: agentName })}
                testId="agent-ladder-note-go-back-first"
            />
        );
    }
    return (
        <LadderNote sentence={t('narrowOnly')} testId="agent-ladder-note-narrow-only">
            <Link href={WORKSPACE_LADDER_HREF} className={LINK}>
                {t('openLadder')}
            </Link>
        </LadderNote>
    );
}

function RevertDialog({
    entry,
    agentName,
    isFreeAfterwards,
    saving,
    onConfirm,
    onCancel,
}: {
    entry: ResolvedLadderEntry;
    agentName: string;
    isFreeAfterwards: boolean;
    saving: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}) {
    const t = useTranslations('dashboard.agentsPage.safetyTab');
    const tGoBack = useTranslations('dashboard.settings.safety.goBack');
    const names = useSafetyNames();
    const name = names.category(entry.category);
    const rung = names.rung(entry.workspaceRung ?? entry.defaultRung);

    return (
        <RungDialog
            title={t('revertTitle', { category: name, agent: agentName })}
            confirmLabel={tGoBack('confirm')}
            nameToType={isFreeAfterwards ? name : null}
            saving={saving}
            onConfirm={onConfirm}
            onCancel={onCancel}
        >
            <p>
                {isFreeAfterwards
                    ? t('revertFree', { agent: agentName })
                    : t('revertBack', { agent: agentName, rung })}
            </p>
        </RungDialog>
    );
}

/** Where the rest of the answer is: the workspace ladder, the log, and the agent's guardrails. */
export function AgentSafetyNotes({ agentId, agentName }: { agentId: string; agentName: string }) {
    const t = useTranslations('dashboard.agentsPage.safetyTab');
    const guardrailsHref = `${ROUTES.DASHBOARD_AGENT_DASHBOARD(agentId)}#${AGENT_GUARDRAILS_ANCHOR}`;

    return (
        <div className="space-y-1 text-sm text-text-muted dark:text-text-muted-dark">
            <p>
                {t('subtitle')}{' '}
                <Link href={WORKSPACE_LADDER_HREF} className={LINK}>
                    {t('openLadder')}
                </Link>
            </p>
            <p>{t('startingNote', { agent: agentName })}</p>
            <p>{t('heldNote')}</p>
            <p>
                {t('guardrails')}{' '}
                <Link href={guardrailsHref} className={LINK}>
                    {t('openGuardrails')}
                </Link>
            </p>
        </div>
    );
}
