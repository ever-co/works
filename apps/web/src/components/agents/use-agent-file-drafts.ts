'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
    keepAgentFileVersionAction,
    readAgentFileAction,
    restoreAgentFileVersionAction,
} from '@/app/actions/agent-file-versions';
import type { AgentFileBody, AgentFileName } from '@/lib/api/agents';
import { saveAgentFile } from './agent-file-save';

const AUTOSAVE_DELAY_MS = 800;

export type AgentFileStatus = 'idle' | 'saving' | 'saved' | 'conflict' | 'error';

export interface AgentFileDraft {
    /** What the person sees and types. */
    text: string;
    /** What the server has, as far as this page knows. */
    savedText: string;
    hash: string;
    status: AgentFileStatus;
    /** What the file holds now, when it changed elsewhere before `text` could be saved. */
    otherText: string | null;
    /** The person chose `text` over `savedText`, so the next save keeps that one as a version. */
    keepReplaced: boolean;
}

export type RestoreOutcome = 'restored' | 'conflict' | 'failed';

/** A file without a draft could not be read, so the page doesn't know its text. */
export type AgentFileDrafts = Partial<Record<AgentFileName, AgentFileDraft>>;

const NO_DRAFT: AgentFileDraft = {
    text: '',
    savedText: '',
    hash: '',
    status: 'idle',
    otherText: null,
    keepReplaced: false,
};

function draftAsRead(file: AgentFileBody): AgentFileDraft {
    return { ...NO_DRAFT, text: file.body, savedText: file.body, hash: file.hash };
}

function draftsOf(files: AgentFileBody[]): AgentFileDrafts {
    const drafts: AgentFileDrafts = {};
    for (const file of files) {
        drafts[file.name] = draftAsRead(file);
    }
    return drafts;
}

function isUnsaved(draft: AgentFileDraft): boolean {
    return draft.text !== draft.savedText;
}

/**
 * The texts of an Agent's files while a person writes in them. Each text is saved 800 ms after
 * its last key, at once when the person opens another file or leaves the page, and one save at a
 * time, because each one needs the hash the one before it returned. A file that changed elsewhere
 * is never overwritten and the person's text never thrown away: both stay until they choose.
 */
export function useAgentFileDrafts(agentId: string, files: AgentFileBody[]) {
    const [drafts, setDrafts] = useState<AgentFileDrafts>(() => draftsOf(files));
    const latest = useRef<AgentFileDrafts>(drafts);
    const timers = useRef(new Map<AgentFileName, ReturnType<typeof setTimeout>>());
    const queue = useRef<Promise<unknown>>(Promise.resolve());

    const draftOf = useCallback((name: AgentFileName) => latest.current[name] ?? NO_DRAFT, []);

    const change = useCallback(
        (name: AgentFileName, patch: Partial<AgentFileDraft>) => {
            latest.current = { ...latest.current, [name]: { ...draftOf(name), ...patch } };
            setDrafts(latest.current);
        },
        [draftOf],
    );

    /**
     * The hash covers all five files. A file this page read under `from` is up to date under `to`
     * too. One it read under an older hash may have changed elsewhere, so that one keeps its hash and
     * its next save asks the server first.
     */
    const moveHash = useCallback(
        (from: string, to: string) => {
            for (const name of Object.keys(latest.current) as AgentFileName[]) {
                if (draftOf(name).hash === from) change(name, { hash: to });
            }
        },
        [change, draftOf],
    );

    /** Read a file that could not be read when the page opened. When it fails again, nothing changes. */
    const readAgain = useCallback(
        async (name: AgentFileName) => {
            const answer = await readAgentFileAction(agentId, name).catch(() => null);
            if (answer?.ok) change(name, draftAsRead(answer.data));
        },
        [agentId, change],
    );

    const inTurn = useCallback(<T>(work: () => Promise<T>): Promise<T> => {
        const turn = queue.current.then(work);
        queue.current = turn.catch(() => undefined);
        return turn;
    }, []);

    const stopTimer = useCallback((name: AgentFileName) => {
        clearTimeout(timers.current.get(name));
        timers.current.delete(name);
    }, []);

    const saveNow = useCallback(
        async (name: AgentFileName) => {
            const draft = draftOf(name);
            if (draft.status === 'conflict') return;
            if (!isUnsaved(draft)) {
                if (draft.status === 'error') change(name, { status: 'idle' });
                return;
            }
            change(name, { status: 'saving' });
            const outcome = await saveAgentFile(agentId, name, draft).catch(
                () => ({ kind: 'failed' }) as const,
            );
            if (outcome.kind === 'saved') {
                moveHash(outcome.replacedHash, outcome.hash);
                change(name, {
                    status: 'saved',
                    savedText: draft.text,
                    hash: outcome.hash,
                    keepReplaced: false,
                });
                return;
            }
            if (outcome.kind === 'changedElsewhere') {
                const { otherText, hash } = outcome;
                change(name, { status: 'conflict', otherText, hash });
                return;
            }
            change(name, { status: 'error' });
        },
        [agentId, change, draftOf, moveHash],
    );

    /** Save what is typed now, without waiting for the pause after the last key. */
    const save = useCallback(
        (name: AgentFileName) => {
            stopTimer(name);
            return inTurn(() => saveNow(name));
        },
        [inTurn, saveNow, stopTimer],
    );

    const edit = useCallback(
        (name: AgentFileName, text: string) => {
            change(name, { text });
            stopTimer(name);
            if (draftOf(name).status === 'conflict') return;
            timers.current.set(
                name,
                setTimeout(() => void save(name), AUTOSAVE_DELAY_MS),
            );
        },
        [change, draftOf, save, stopTimer],
    );

    /** Another part of the page saved the file. Text typed meanwhile becomes a conflict. */
    const savedElsewhere = useCallback(
        (name: AgentFileName, savedText: string, hash: string) => {
            stopTimer(name);
            const draft = draftOf(name);
            moveHash(draft.hash, hash);
            const wasTyping = isUnsaved(draft) && draft.text !== savedText;
            if (wasTyping) {
                change(name, { status: 'conflict', otherText: savedText, hash });
                return;
            }
            change(name, { status: 'saved', text: savedText, savedText, hash, otherText: null });
        },
        [change, draftOf, moveHash, stopTimer],
    );

    /** End a conflict with the person's text. The other one is a version already. */
    const keepMine = useCallback(
        (name: AgentFileName) => {
            const { otherText } = draftOf(name);
            change(name, {
                status: 'idle',
                savedText: otherText ?? '',
                otherText: null,
                keepReplaced: true,
            });
            return save(name);
        },
        [change, draftOf, save],
    );

    /** End a conflict with the other text. The person's own one is kept as a version first. */
    const takeOther = useCallback(
        async (name: AgentFileName): Promise<boolean> => {
            const { text, otherText } = draftOf(name);
            if (otherText === null) return false;
            if (text !== '') {
                const kept = await keepAgentFileVersionAction(agentId, name, text).catch(
                    () => null,
                );
                if (!kept?.ok) return false;
            }
            change(name, {
                status: 'idle',
                text: otherText,
                savedText: otherText,
                otherText: null,
            });
            return true;
        },
        [agentId, change, draftOf],
    );

    /** What is typed is saved first, so it is among the versions when the earlier text comes back. */
    const restore = useCallback(
        (name: AgentFileName, versionId: string): Promise<RestoreOutcome> => {
            stopTimer(name);
            return inTurn(async () => {
                await saveNow(name);
                const { status } = draftOf(name);
                if (status === 'conflict') return 'conflict';
                if (status === 'error') return 'failed';
                const restored = await restoreAgentFileVersionAction(
                    agentId,
                    name,
                    versionId,
                ).catch(() => null);
                if (!restored?.ok) return 'failed';
                const { body, newHash, replacedHash } = restored.data;
                moveHash(replacedHash, newHash);
                change(name, {
                    status: 'saved',
                    text: body,
                    savedText: body,
                    hash: newHash,
                    otherText: null,
                });
                return 'restored';
            });
        },
        [agentId, change, draftOf, inTurn, moveHash, saveNow, stopTimer],
    );

    const saveAll = useCallback(() => {
        for (const name of Object.keys(latest.current) as AgentFileName[]) {
            if (isUnsaved(draftOf(name))) void save(name);
        }
    }, [draftOf, save]);

    useEffect(() => {
        const saveWhenHidden = () => {
            if (document.visibilityState === 'hidden') saveAll();
        };
        const askBeforeLosingText = (event: BeforeUnloadEvent) => {
            const names = Object.keys(latest.current) as AgentFileName[];
            if (names.some((name) => isUnsaved(draftOf(name)))) event.preventDefault();
        };
        document.addEventListener('visibilitychange', saveWhenHidden);
        window.addEventListener('beforeunload', askBeforeLosingText);
        return () => {
            document.removeEventListener('visibilitychange', saveWhenHidden);
            window.removeEventListener('beforeunload', askBeforeLosingText);
        };
    }, [draftOf, saveAll]);

    // Going to another page of the app: what is typed is saved, and a text that waits for a
    // decision is kept as a version, because nothing on the next page would show it.
    useEffect(() => {
        const running = timers.current;
        return () => {
            for (const timer of running.values()) clearTimeout(timer);
            running.clear();
            for (const [name, draft] of Object.entries(latest.current)) {
                if (draft.status !== 'conflict' || draft.text === '') continue;
                void keepAgentFileVersionAction(agentId, name as AgentFileName, draft.text).catch(
                    () => undefined,
                );
            }
            saveAll();
        };
    }, [agentId, saveAll]);

    return { drafts, readAgain, edit, save, savedElsewhere, keepMine, takeOther, restore };
}
