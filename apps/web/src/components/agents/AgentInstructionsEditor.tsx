'use client';

import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import { History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AgentContextReport } from '@/components/memory/AgentContextReport';
import type { AgentFileBody, AgentFileName } from '@/lib/api/agents';
import { AgentFileConflict } from './AgentFileConflict';
import { AgentFileLoad } from './AgentFileLoad';
import { AgentFileUnread } from './AgentFileUnread';
import { AgentFileVersionsDialog } from './AgentFileVersionsDialog';
import { AgentFleetActionsSection } from './AgentFleetActionsSection';
import { useAgentContextLoad, type AgentFileTexts } from './use-agent-context-load';
import { useAgentFileDrafts, type AgentFileDrafts } from './use-agent-file-drafts';

const FILE_TABS: AgentFileName[] = [
    'SOUL.md',
    'AGENTS.md',
    'HEARTBEAT.md',
    'TOOLS.md',
    'agent.yml',
];

/** What the server holds of each file, as far as the page knows. */
function savedTextsOf(drafts: AgentFileDrafts): AgentFileTexts {
    const texts: AgentFileTexts = {};
    for (const name of FILE_TABS) {
        const draft = drafts[name];
        texts[name] = draft?.otherText ?? draft?.savedText ?? '';
    }
    return texts;
}

/**
 * Agents/Skills/Tasks PR #1017 — Phase 5.6. 5-pill instructions
 * editor. Tabs across the 5 canonical files. `useAgentFileDrafts`
 * holds the texts and saves them: 800 ms after the last key, and at
 * once when the person opens another file or leaves the page. A file
 * that changed elsewhere shows both texts to choose from, and
 * "Earlier versions" brings back an older one (AW-07). Below the
 * text a meter says how much of it a run reads. A file that could
 * not be read has no field until it is read.
 *
 * v1 uses textarea — Tiptap reuse of `KbEditor.tsx` lands in a
 * later sub-tick once the shared editor toolbar is extracted.
 */
export function AgentInstructionsEditor({
    agentId,
    files,
    fleetActions = false,
}: {
    agentId: string;
    /** The files that were read. One that is missing here could not be read. */
    files: AgentFileBody[];
    /** FL-06 P3: show the Fleet actions section under agent.yml (while sessions are on). */
    fleetActions?: boolean;
}) {
    const t = useTranslations('dashboard.agentsPage.instructions');
    const tVersions = useTranslations('dashboard.agentsPage.instructionVersions');
    const { drafts, readAgain, edit, save, savedElsewhere, keepMine, takeOther, restore } =
        useAgentFileDrafts(agentId, files);
    const [active, setActive] = useState<AgentFileName>('SOUL.md');
    const [versionsOpen, setVersionsOpen] = useState(false);
    const [choosing, setChoosing] = useState(false);

    const savedVersion = FILE_TABS.map((name) => drafts[name]?.hash ?? '').join(' ');
    const measured = useAgentContextLoad(agentId, savedTextsOf(drafts), savedVersion);

    const activeDraft = drafts[active];
    const isUnread = activeDraft === undefined;
    const isSettingsFile = active === 'agent.yml';
    const showsFleetActions = isSettingsFile && fleetActions && !isUnread;
    const activeBody = activeDraft?.text ?? '';
    const activeStatus = activeDraft?.status ?? 'idle';
    const otherText = activeDraft?.otherText ?? null;

    const saveActive = useCallback(() => save(active), [active, save]);

    const openFile = (name: AgentFileName) => {
        void save(active);
        setActive(name);
    };

    const takeOtherText = async () => {
        setChoosing(true);
        const taken = await takeOther(active);
        setChoosing(false);
        return taken;
    };

    return (
        <div className="p-6 space-y-4 max-w-screen-2xl mx-auto">
            <div className="flex items-center gap-2 flex-wrap">
                {FILE_TABS.map((name) => {
                    const isActive = active === name;
                    const s = drafts[name]?.status ?? 'error';
                    return (
                        <button
                            key={name}
                            type="button"
                            onClick={() => openFile(name)}
                            className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                                isActive
                                    ? 'border-primary bg-primary/10 text-primary'
                                    : 'border-border/60 dark:border-border-dark/60 text-text-secondary dark:text-text-secondary-dark hover:text-text dark:hover:text-text-dark'
                            }`}
                        >
                            <span>{name}</span>
                            {s === 'saving' && <span className="ms-1 opacity-60">…</span>}
                            {s === 'saved' && <span className="ms-1 text-success">✓</span>}
                            {s === 'conflict' && <span className="ms-1 text-warning">!</span>}
                            {s === 'error' && <span className="ms-1 text-danger">×</span>}
                        </button>
                    );
                })}
                {!isUnread && (
                    <Button
                        size="sm"
                        variant="ghost"
                        className="ms-auto"
                        onClick={() => setVersionsOpen(true)}
                        data-testid="agent-file-versions-open"
                    >
                        <History aria-hidden="true" className="h-3.5 w-3.5" />
                        {tVersions('open')}
                    </Button>
                )}
            </div>

            {otherText !== null && (
                <AgentFileConflict
                    key={active}
                    mine={activeBody}
                    other={otherText}
                    busy={choosing}
                    onKeepMine={() => void keepMine(active)}
                    onTakeOther={takeOtherText}
                />
            )}
            {activeStatus === 'error' && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-danger/40 bg-danger/10 text-danger text-xs px-3 py-2"
                >
                    <span className="min-w-0">{t('saveFailed')}</span>
                    <Button size="sm" onClick={() => void save(active)}>
                        {tVersions('retry')}
                    </Button>
                </div>
            )}

            {isUnread && (
                <AgentFileUnread key={active} name={active} onRetry={() => readAgain(active)} />
            )}
            {!isUnread && (
                <textarea
                    dir="auto"
                    value={activeBody}
                    onChange={(e) => edit(active, e.target.value)}
                    readOnly={choosing}
                    className="w-full min-h-[480px] rounded-lg border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-4 font-mono text-xs text-text dark:text-text-dark"
                    spellCheck={false}
                    aria-label={active}
                />
            )}
            {measured.load ? (
                <AgentFileLoad
                    name={active}
                    load={measured.load}
                    text={measured.texts[active] ?? ''}
                />
            ) : null}
            {/* FL-06 P3 (spec FR-27): the Fleet actions section over agent.yml's `fleet` block. */}
            {showsFleetActions ? (
                <AgentFleetActionsSection
                    agentId={agentId}
                    expectedHash={drafts['agent.yml']?.hash}
                    onSaved={(body, hash) => savedElsewhere('agent.yml', body, hash)}
                />
            ) : null}

            <AgentContextReport
                load={measured.load}
                failed={measured.failed}
                onRetry={measured.retry}
            />

            {!isUnread && (
                <AgentFileVersionsDialog
                    key={`versions-${active}`}
                    agentId={agentId}
                    file={active}
                    currentText={activeBody}
                    open={versionsOpen}
                    onOpenChange={setVersionsOpen}
                    saveTyped={saveActive}
                    onRestore={(versionId) => restore(active, versionId)}
                />
            )}
        </div>
    );
}
