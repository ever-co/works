'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { useDateTimeText } from '@/components/ui/show-datetime';
import {
    listAgentFileVersionsAction,
    readAgentFileVersionAction,
} from '@/app/actions/agent-file-versions';
import type { AgentFileName, AgentFileVersion } from '@/lib/api/agents';
import { TextDifference } from './TextDifference';
import type { RestoreOutcome } from './use-agent-file-drafts';

type ListState = 'loading' | 'failed' | 'ready';

/** The texts one file had, newest first: compare one with the text now, or bring it back. */
export function AgentFileVersionsDialog({
    agentId,
    file,
    currentText,
    open,
    onOpenChange,
    saveTyped,
    onRestore,
}: {
    agentId: string;
    file: AgentFileName;
    currentText: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Saves what is typed, so the list has it and the text before it can be restored. */
    saveTyped: () => Promise<void>;
    onRestore: (versionId: string) => Promise<RestoreOutcome>;
}) {
    const t = useTranslations('dashboard.agentsPage.instructionVersions');
    const dateTimeText = useDateTimeText();
    const [state, setState] = useState<ListState>('loading');
    const [versions, setVersions] = useState<AgentFileVersion[]>([]);
    const [total, setTotal] = useState(0);
    const [restoringId, setRestoringId] = useState<string | null>(null);

    const load = useCallback(
        async (offset: number) => {
            setState('loading');
            // The list of the last time can miss the newest versions and mark an old one as current.
            if (offset === 0) setVersions([]);
            const result = await listAgentFileVersionsAction(agentId, file, offset).catch(
                () => null,
            );
            if (!result?.ok) {
                setState('failed');
                return;
            }
            const { data, meta } = result.data;
            setVersions((shown) => {
                const newer = shown.slice(0, offset);
                const shownIds = new Set(newer.map((version) => version.id));
                return [...newer, ...data.filter((version) => !shownIds.has(version.id))];
            });
            setTotal(meta.total);
            setState('ready');
        },
        [agentId, file],
    );

    useEffect(() => {
        if (open) void saveTyped().then(() => load(0));
    }, [open, load, saveTyped]);

    const restore = async (version: AgentFileVersion) => {
        setRestoringId(version.id);
        const outcome = await onRestore(version.id);
        setRestoringId(null);
        if (outcome === 'failed') {
            toast.error(t('restoreFailed'));
            return;
        }
        onOpenChange(false);
        if (outcome === 'conflict') {
            toast.warning(t('restoreBlocked', { file }));
            return;
        }
        toast.success(t('restored', { file, time: dateTimeText(version.savedAt) }));
    };

    const isEmpty = state === 'ready' && versions.length === 0;
    const hasOlder = state === 'ready' && versions.length < total;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-3xl">
                <DialogClose onClose={() => onOpenChange(false)} />
                <DialogHeader className="pe-8">
                    <DialogTitle className="text-sm font-medium text-text dark:text-text-dark">
                        {t('title', { file })}
                    </DialogTitle>
                    <DialogDescription>{t('description')}</DialogDescription>
                </DialogHeader>

                {isEmpty ? (
                    <p className="text-sm text-text-muted dark:text-text-muted-dark">
                        {t('empty')}
                    </p>
                ) : null}

                <ul className="divide-y divide-border/60 dark:divide-border-dark/60">
                    {versions.map((version) => (
                        <VersionRow
                            key={version.id}
                            agentId={agentId}
                            file={file}
                            version={version}
                            savedAt={dateTimeText(version.savedAt)}
                            currentText={currentText}
                            restoring={restoringId === version.id}
                            restoreDisabled={restoringId !== null}
                            onRestore={() => void restore(version)}
                        />
                    ))}
                </ul>

                {state === 'loading' ? (
                    <p
                        role="status"
                        className="py-3 text-sm text-text-muted dark:text-text-muted-dark"
                    >
                        {t('loading')}
                    </p>
                ) : null}
                {state === 'failed' ? (
                    <div role="alert" className="flex flex-wrap items-center gap-3 py-3">
                        <p className="text-sm text-danger">{t('loadFailed')}</p>
                        <Button size="sm" onClick={() => void load(versions.length)}>
                            {t('retry')}
                        </Button>
                    </div>
                ) : null}
                {hasOlder ? (
                    <Button
                        size="sm"
                        variant="ghost"
                        className="mt-3"
                        onClick={() => void load(versions.length)}
                    >
                        {t('more')}
                    </Button>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}

function VersionRow({
    agentId,
    file,
    version,
    savedAt,
    currentText,
    restoring,
    restoreDisabled,
    onRestore,
}: {
    agentId: string;
    file: AgentFileName;
    version: AgentFileVersion;
    savedAt: string;
    currentText: string;
    restoring: boolean;
    restoreDisabled: boolean;
    onRestore: () => void;
}) {
    const t = useTranslations('dashboard.agentsPage.instructionVersions');
    const [shown, setShown] = useState(false);
    const [body, setBody] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);

    const read = async () => {
        setFailed(false);
        const result = await readAgentFileVersionAction(agentId, file, version.id).catch(
            () => null,
        );
        if (!result?.ok) {
            setFailed(true);
            return;
        }
        setBody(result.data.body);
    };

    const toggle = () => {
        setShown((wasShown) => !wasShown);
        const needsText = !shown && body === null;
        if (needsText) void read();
    };

    return (
        <li className="space-y-3 py-3" data-testid="agent-file-version">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                    <p className="flex flex-wrap items-center gap-2 text-sm text-text dark:text-text-dark">
                        <time dateTime={version.savedAt}>{savedAt}</time>
                        {version.current ? (
                            <span className="rounded-full bg-success/10 px-2 py-0.5 text-xs text-success">
                                {t('current')}
                            </span>
                        ) : null}
                    </p>
                    <p className="text-xs text-text-muted dark:text-text-muted-dark">
                        {t(authorKey(version))} · {t('characters', { count: version.characters })}
                    </p>
                </div>
                {version.current ? null : (
                    <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="ghost" aria-expanded={shown} onClick={toggle}>
                            {shown ? t('hide') : t('show')}
                        </Button>
                        <Button
                            size="sm"
                            variant="ghost"
                            className="border border-border dark:border-border-dark"
                            loading={restoring}
                            disabled={restoreDisabled}
                            onClick={onRestore}
                        >
                            {t('restore')}
                        </Button>
                    </div>
                )}
            </div>
            {shown && failed ? (
                <div role="alert" className="flex flex-wrap items-center gap-3">
                    <p className="text-xs text-danger">{t('loadFailed')}</p>
                    <Button size="sm" onClick={() => void read()}>
                        {t('retry')}
                    </Button>
                </div>
            ) : null}
            {shown && !failed && body === null ? (
                <p role="status" className="text-xs text-text-muted dark:text-text-muted-dark">
                    {t('loading')}
                </p>
            ) : null}
            {shown && body !== null ? (
                <TextDifference
                    before={body}
                    after={currentText}
                    beforeLabel={t('onlyInVersion')}
                    afterLabel={t('onlyInCurrent')}
                />
            ) : null}
        </li>
    );
}

function authorKey(version: AgentFileVersion) {
    if (version.authorKind === 'agent') return 'byAgent';
    if (version.authorKind === 'system') return 'byUnknown';
    if (version.byYou) return 'byYou';
    return 'byTeammate';
}
