'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useEditor, EditorContent, ReactRenderer, type Editor } from '@tiptap/react';
import Placeholder from '@tiptap/extension-placeholder';
import Typography from '@tiptap/extension-typography';
import { Markdown } from 'tiptap-markdown';
import { MarkdownLink } from '@/components/markdown/markdown-link';
import { MarkdownStarterKit } from '@/components/markdown/markdown-starter-kit';
import { MarkdownText } from '@/components/markdown/markdown-text';
import { RepresentableEmphasis } from '@/components/markdown/representable-emphasis';
import { cn } from '@/lib/utils/cn';
import { updateKbDocumentAction } from '@/app/actions/works/kb-document';
import { KeptTextNotice } from '@/components/common/KeptTextNotice';
import { LeaveDialog } from '@/components/works/detail/home-page/HomePageDialogs';
import { useLeaveGuard } from '@/components/works/detail/home-page/use-leave-guard';
import { useAutosaveStatus, type SaveStatus } from '@/lib/kb/use-autosave-status';
import { mergeLineChanges } from '@/lib/kb/merge-line-changes';
import { readKeptText, writeKeptText } from '@/lib/kb/use-kept-text';
import {
    WorkbenchWikilinkExtension,
    type WikilinkSuggestionItem,
    type WikilinkSuggestionRenderer,
    type WikilinkSuggestionRenderProps,
} from './extensions/wikilink-suggestion';
import {
    createWorkbenchMentionExtension,
    type MentionSuggestionItem,
    type MentionSuggestionRenderer,
    type MentionSuggestionRenderProps,
} from './extensions/mention-suggestion';
import {
    WorkbenchWikilinkSuggestionList,
    type WorkbenchWikilinkSuggestionListHandle,
} from './WorkbenchWikilinkSuggestionList';
import {
    WorkbenchMentionSuggestionList,
    type WorkbenchMentionSuggestionListHandle,
} from './WorkbenchMentionSuggestionList';
import { KbNotSavedBanner, NoticeBanner } from './KbNotSavedBanner';
import type { KbDocumentBodyDto, KbDocumentDto } from '@ever-works/contracts';

/**
 * EW-641 slice B — Tiptap WYSIWYG editor that replaces the slice-A
 * Markdown split-pane.
 *
 * Drop-in replacement for `MarkdownEditor`. Same autosave contract
 * (`updateKbDocumentAction`, 800ms debounce, "Saved Ns ago" pill, 409
 * conflict banner, 423 locked banner) — the autosave plumbing is
 * shared via `useAutosaveStatus` so both editors stay aligned.
 *
 * Extras over slice A:
 *  - WYSIWYG editing via Tiptap on top of a Markdown round-trip
 *    (`tiptap-markdown`). The editor reads / writes Markdown so the
 *    persisted body shape doesn't change.
 *  - `[[…` triggers a wikilink popover (workbench extension). Selecting
 *    a result inserts an inline `<a>` (Tiptap Link mark) pointing at the
 *    new workbench URL — `/works/{workId}/kb/{doc.path}`.
 *  - `@…` triggers a unified mention popover (docs + agents). Selecting
 *    inserts a proper Tiptap Mention node with `{ id, label, kind }`
 *    attrs, rendered as a coloured pill via `kb-mention-chip` + the
 *    `data-kb-mention-kind` attribute.
 *
 * Tiptap on React 19 strict mode needs `immediatelyRender: false`.
 */
export interface TiptapEditorProps {
    workId: string;
    document: KbDocumentDto;
    /** Called with the freshly-confirmed body each time the autosave round-trips. */
    onSaved?: (document: KbDocumentBodyDto) => void;
    /** Override the 800ms autosave debounce — tests pass 0 for sync runs. */
    autosaveDebounceMs?: number;
    /** Banner Reload handler when a 409 conflict surfaces; defaults to `location.reload`. */
    onReload?: () => void;
    /** Initial body — defaults to `document.body` when present (KbDocumentBodyDto). */
    initialBody?: string;
}

const DEFAULT_AUTOSAVE_DEBOUNCE_MS = 800;

/** A typed text and the server's text it was typed on, so a later visit can still compare the two. */
interface KeptBody {
    body: string;
    baseBody: string;
    baseRevision?: number;
}

function keptBodyKey(documentId: string): string {
    return `work-document:${documentId}`;
}

export function TiptapEditor({
    workId,
    document,
    onSaved,
    autosaveDebounceMs = DEFAULT_AUTOSAVE_DEBOUNCE_MS,
    onReload,
    initialBody,
}: TiptapEditorProps) {
    const t = useTranslations('dashboard.workDetail.kb');
    const startBody = initialBody ?? (isBodyDto(document) ? document.body : '');
    const docIdRef = useRef(document.id);
    // The body the editor's text is based on (the server's, as loaded or last
    // saved) and its fingerprint: every save sends the fingerprint, so a save
    // made on a body the server has since changed (another edit, or a rename
    // that rewrote this document's links) is refused (409 → the conflict
    // banner) instead of writing the old text back over it. A title or tag
    // edit leaves the fingerprint alone, so it never makes a save conflict.
    const baseHashRef = useRef<string | undefined>(document.contentHash);
    const baseBodyRef = useRef(startBody);
    // The revision of that base: a re-read document is newer only when its
    // revision is higher (a page read from before the last save is not).
    const baseRevisionRef = useRef<number | undefined>(document.revision);
    // The page's document fingerprint the editor has already dealt with.
    const propHashRef = useRef<string | undefined>(document.contentHash);
    // "Keep my version": the next save goes without the fingerprint check.
    const keepMineRef = useRef(false);
    // Read synchronously when the page re-reads the document, never from React
    // state (a render can lag a keystroke): the text typed and not yet
    // confirmed saved (`null`: none), and whether a save is in flight.
    const unsavedRef = useRef<string | null>(null);
    const inFlightRef = useRef(false);
    // The document whose text from an earlier visit was already looked for.
    const lookedForKeptRef = useRef<string | null>(null);
    const [isFromEarlier, setIsFromEarlier] = useState(false);

    // Written straight to the tab, not by an effect: a save that was on its way
    // when the person left still answers here, with no component to render.
    const noteUnsaved = useCallback(
        (text: string | null) => {
            unsavedRef.current = text;
            const isUnsaved = text !== null && text !== baseBodyRef.current;
            const kept = isUnsaved
                ? {
                      fields: {
                          body: text,
                          baseBody: baseBodyRef.current,
                          baseRevision: baseRevisionRef.current,
                      },
                      baseContentHash: baseHashRef.current,
                  }
                : null;
            writeKeptText<KeptBody>(keptBodyKey(document.id), kept);
        },
        [document.id],
    );

    const save = useCallback(
        async ({ candidate }: { candidate: string }) => {
            const isKeepingMine = keepMineRef.current;
            const baseContentHash = isKeepingMine ? undefined : baseHashRef.current;
            keepMineRef.current = false;
            inFlightRef.current = true;
            let result: Awaited<ReturnType<typeof updateKbDocumentAction>>;
            try {
                result = await updateKbDocumentAction({
                    workId,
                    docId: document.id,
                    body: { body: candidate },
                    ...(baseContentHash ? { baseContentHash } : {}),
                });
            } catch (error) {
                if (isKeepingMine) keepMineRef.current = true;
                throw error;
            } finally {
                inFlightRef.current = false;
            }
            if (result.success) {
                const confirmedBody = result.data?.body ?? candidate;
                const isStillOpen = docIdRef.current === document.id;
                if (isStillOpen) {
                    baseHashRef.current = result.data?.contentHash ?? baseHashRef.current;
                    baseRevisionRef.current = result.data?.revision ?? baseRevisionRef.current;
                    baseBodyRef.current = confirmedBody;
                    // Typed nothing more while it saved: nothing is unsaved now.
                    const isAllSaved = unsavedRef.current === candidate;
                    noteUnsaved(isAllSaved ? null : unsavedRef.current);
                    setIsFromEarlier(false);
                }
                if (result.data) onSaved?.(result.data);
                return { success: true, confirmedBody };
            }
            // The choice stands until a save lands: "Try again" must not ask for it a second time.
            if (isKeepingMine) keepMineRef.current = true;
            return { success: false, error: result.error, problem: result.problem };
        },
        [workId, document.id, onSaved, noteUnsaved],
    );

    const autosave = useAutosaveStatus({
        initialBody: startBody,
        debounceMs: autosaveDebounceMs,
        save,
    });

    const { hasUnsaved } = autosave;
    const isRefused = autosave.errorKind !== null;
    const hasTyped = autosave.status !== 'idle';
    const isWatchingTab = hasTyped && !isRefused;
    // A save on its way needs no question inside the app: it lands on the next
    // page too. A refused one is in this tab only, so its links wait for an answer.
    const guard = useLeaveGuard(isRefused);

    useEffect(() => {
        if (!isWatchingTab) return;
        const askBeforeClosing = (event: BeforeUnloadEvent) => {
            if (hasUnsaved()) event.preventDefault();
        };
        window.addEventListener('beforeunload', askBeforeClosing);
        return () => window.removeEventListener('beforeunload', askBeforeClosing);
    }, [isWatchingTab, hasUnsaved]);

    const wikilinkRenderFactory = useMemo(() => createWikilinkRenderFactory(), []);
    const mentionRenderFactory = useMemo(() => createMentionRenderFactory(), []);

    const editor = useEditor({
        immediatelyRender: false,
        extensions: [
            // Tiptap 3's StarterKit also bundles Link, Underline, TrailingNode and ListKeymap.
            // Link is configured on its own below (a second `link` would be a duplicate), and the
            // other three stay off to keep the v2 behaviour: TrailingNode would add an empty
            // paragraph after a closing heading or list that the v2 editor never added (a document
            // change, so an autosave), and markdown has no underline. Its text node is replaced by
            // the rich fields' `MarkdownText`, which writes `<`, `>` and `&` as typed (escaped only
            // where Markdown would read them otherwise) instead of every `<` and `>` as an entity,
            // and escapes a block start (`# two`, `- two`, `1. two`, `===`) typed on a line a hard
            // break begins, which would otherwise come back as a heading, a list, and so on. Its
            // hard break is written as a space in a heading, which is one line (`MarkdownStarterKit`),
            // and a link's address is read and written back as typed (`MarkdownLink`), a link whose
            // text is its address still written as an `<address>` autolink.
            MarkdownStarterKit.configure({
                link: false,
                underline: false,
                trailingNode: false,
                listKeymap: false,
                text: false,
            }),
            MarkdownText,
            MarkdownLink.configure({
                autolinks: true,
                openOnClick: false,
                HTMLAttributes: { rel: 'noopener noreferrer' },
            }),
            Placeholder.configure({
                placeholder: t('workbench.editor.placeholder'),
            }),
            Typography,
            Markdown.configure({
                html: false,
                breaks: true,
                transformPastedText: true,
            }),
            // tiptap-markdown saves a stray `**` for emphasis Markdown cannot
            // write as shown (bolding a sentence's final "." saved
            // `celebrate.**`): trim or drop such emphasis in the document.
            RepresentableEmphasis,
            WorkbenchWikilinkExtension.configure({
                workId,
                render: wikilinkRenderFactory,
            }),
            createWorkbenchMentionExtension({
                workId,
                render: mentionRenderFactory,
            }),
        ],
        content: startBody,
        editorProps: {
            attributes: {
                'data-testid': 'kb-tiptap-editor-body',
                class: cn(
                    'prose prose-sm dark:prose-invert max-w-none focus:outline-none',
                    'min-h-[20rem] px-4 py-3',
                ),
            },
        },
    });

    const showServerBody = useCallback(() => {
        const next = initialBody ?? (isBodyDto(document) ? document.body : '');
        baseHashRef.current = document.contentHash;
        baseRevisionRef.current = document.revision;
        propHashRef.current = document.contentHash;
        baseBodyRef.current = next;
        unsavedRef.current = null;
        keepMineRef.current = false;
        autosave.reset(next);
        // `emitUpdate: false` so the new text doesn't fire the autosave
        // listener we just reset above (Tiptap 3 takes an options object; v2
        // took a bare boolean).
        editor?.commands.setContent(next, { emitUpdate: false });
    }, [document, initialBody, editor, autosave]);

    // Reset the autosave machine + editor content whenever the parent
    // swaps to a different document.
    useEffect(() => {
        if (docIdRef.current === document.id) {
            // The same document, re-read by the page (a rename of it or of a
            // document it links to refreshes the page). When the server's body
            // is not the one the editor's text is based on, take it in:
            //  - nothing typed since the last save → show the server's body;
            //  - text typed → carry the server's change over to it when the
            //    two touched different lines (a link rewrite does);
            //  - otherwise keep the typed text: its save conflicts, and the
            //    banner offers to reload or to keep this version.
            const serverHash = document.contentHash;
            const serverRevision = document.revision;
            const serverBody = initialBody ?? (isBodyDto(document) ? document.body : undefined);
            if (!serverHash || serverBody === undefined || typeof serverRevision !== 'number')
                return;
            if (serverHash === propHashRef.current) return; // the same read as before
            if (inFlightRef.current) return; // decided once the save answers (the effect runs again)
            propHashRef.current = serverHash;
            if (
                typeof baseRevisionRef.current === 'number' &&
                serverRevision <= baseRevisionRef.current
            ) {
                return; // not newer than what the editor has (read before its last save)
            }
            baseRevisionRef.current = serverRevision;
            if (serverHash === baseHashRef.current || serverBody === baseBodyRef.current) {
                baseHashRef.current = serverHash; // a title or tag edit: the body is the same
                return;
            }
            const ours =
                unsavedRef.current === null
                    ? undefined
                    : ((editor ? readMarkdown(editor) : undefined) ?? unsavedRef.current);
            const merged =
                typeof ours === 'string'
                    ? mergeLineChanges(baseBodyRef.current, serverBody, ours)
                    : serverBody;
            // The body changed under a pending "Keep my version": the choice
            // was made about the old one, so the next save goes with the check.
            keepMineRef.current = false;
            if (merged === null) return;
            baseHashRef.current = serverHash;
            baseBodyRef.current = serverBody;
            autosave.reset(serverBody);
            editor?.commands.setContent(merged, { emitUpdate: false });
            noteUnsaved(merged === serverBody ? null : merged);
            if (merged !== serverBody) autosave.schedule(merged);
            return;
        }
        docIdRef.current = document.id;
        showServerBody();
    }, [document, initialBody, editor, autosave, noteUnsaved, showServerBody]);

    // A text an earlier visit left unsaved comes back as if it was typed now, on
    // the body it was typed on: when the server's is newer, the effect above
    // takes that in, and a clash ends in the conflict banner.
    useEffect(() => {
        if (!editor || lookedForKeptRef.current === document.id) return;
        lookedForKeptRef.current = document.id;
        const kept = readKeptText<KeptBody>(keptBodyKey(document.id));
        setIsFromEarlier(false);
        if (!kept) return;
        const { body, baseBody, baseRevision } = kept.fields;
        const isOlderRead = (document.revision ?? 0) < (baseRevision ?? 0);
        const isSavedMeanwhile = body === baseBodyRef.current && !isOlderRead;
        if (isSavedMeanwhile) {
            noteUnsaved(null);
            return;
        }
        baseHashRef.current = kept.baseContentHash;
        baseRevisionRef.current = baseRevision;
        propHashRef.current = kept.baseContentHash;
        baseBodyRef.current = baseBody;
        noteUnsaved(body);
        autosave.reset(baseBody);
        editor.commands.setContent(body, { emitUpdate: false });
        autosave.schedule(body);
        setIsFromEarlier(true);
    }, [document, editor, autosave, noteUnsaved]);

    // Wire the editor's `update` event into the autosave scheduler.
    useEffect(() => {
        if (!editor) return;
        const onUpdate = () => {
            const md = readMarkdown(editor);
            if (typeof md !== 'string') return;
            noteUnsaved(md);
            autosave.schedule(md);
        };
        editor.on('update', onUpdate);
        return () => {
            editor.off('update', onUpdate);
        };
    }, [editor, autosave, noteUnsaved]);

    // Save the text as it is over the newer body (whose change — say, a
    // renamed document's links — is then lost in this document).
    const keepMine = () => {
        if (!editor) return;
        const md = readMarkdown(editor);
        if (typeof md !== 'string') return;
        keepMineRef.current = true;
        autosave.schedule(md);
    };

    const discardKept = () => {
        noteUnsaved(null);
        showServerBody();
        setIsFromEarlier(false);
    };

    const reload = () => {
        // The person asks for the server's text: a kept one would come back over it.
        writeKeptText(keptBodyKey(document.id), null);
        if (onReload) {
            onReload();
            return;
        }
        if (typeof window !== 'undefined') {
            window.location.reload();
        }
    };

    return (
        <div
            data-testid="kb-workbench-editor"
            data-doc-id={document.id}
            data-status={autosave.status}
            className="flex h-full min-h-[24rem] flex-col"
        >
            <div className="flex items-center justify-end gap-2 px-4 py-1.5">
                <StatusIndicator
                    status={autosave.status}
                    savedAt={autosave.savedAt}
                    labels={{
                        saving: t('workbench.editor.saving'),
                        saved: (seconds) => t('workbench.editor.savedAt', { seconds }),
                    }}
                />
            </div>

            {autosave.errorKind === 'conflict' ? (
                <NoticeBanner
                    testId="kb-workbench-conflict-banner"
                    message={t('workbench.conflict')}
                    actionLabel={t('workbench.reload')}
                    onAction={reload}
                    secondaryActionLabel={t('workbench.keepMine')}
                    onSecondaryAction={keepMine}
                />
            ) : null}

            {autosave.errorKind === 'locked' ? (
                <NoticeBanner
                    testId="kb-workbench-locked-banner"
                    message={t('workbench.locked')}
                    secondaryActionLabel={t('workbench.notSaved.retry')}
                    onSecondaryAction={autosave.retry}
                />
            ) : null}

            <KbNotSavedBanner kind={autosave.errorKind} onRetry={autosave.retry} />

            {isFromEarlier ? (
                <div className="mx-4 mt-1">
                    <KeptTextNotice
                        testId="kb-workbench-kept"
                        disabled={autosave.status === 'saving'}
                        onDiscard={discardKept}
                    />
                </div>
            ) : null}

            <LeaveDialog
                isOpen={guard.isAsking}
                body={t('workbench.notSaved.leaveBody')}
                onStay={guard.stay}
                onLeave={guard.leave}
            />

            <div className="flex flex-1 flex-col overflow-auto">
                <div
                    className={cn(
                        'm-4 flex-1 rounded-md border border-border/60 dark:border-border-dark/60',
                        'bg-card/70 dark:bg-card-primary-dark/10',
                    )}
                >
                    {editor ? (
                        <EditorContent editor={editor} />
                    ) : (
                        <div
                            data-testid="kb-tiptap-editor-body"
                            className="min-h-[20rem] px-4 py-3 text-sm italic text-text-muted dark:text-text-muted-dark/60"
                        >
                            {t('workbench.editor.placeholder')}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

function isBodyDto(document: KbDocumentDto | KbDocumentBodyDto): document is KbDocumentBodyDto {
    return typeof (document as KbDocumentBodyDto).body === 'string';
}

function readMarkdown(editor: Editor): string | undefined {
    const storage = editor.storage as unknown as Record<string, { getMarkdown?: () => string }>;
    return storage.markdown?.getMarkdown?.();
}

interface StatusIndicatorProps {
    status: SaveStatus;
    savedAt: number | null;
    labels: { saving: string; saved: (seconds: number) => string };
}

function StatusIndicator({ status, savedAt, labels }: StatusIndicatorProps) {
    const [, force] = useState(0);
    // Re-render once per second while we have a `savedAt` so the
    // "Saved 2s ago" copy stays fresh without flooding the React tree.
    useEffect(() => {
        if (savedAt === null) return;
        const interval = setInterval(() => force((v) => v + 1), 1000);
        return () => clearInterval(interval);
    }, [savedAt]);

    if (status === 'saving') {
        return (
            <span
                data-testid="kb-workbench-status"
                data-status="saving"
                className="text-xs text-text-muted dark:text-text-muted-dark/70"
            >
                {labels.saving}
            </span>
        );
    }
    if (status === 'saved' && savedAt !== null) {
        const seconds = Math.max(0, Math.floor((Date.now() - savedAt) / 1000));
        return (
            <span
                data-testid="kb-workbench-status"
                data-status="saved"
                className="text-xs text-emerald-700 dark:text-emerald-300"
            >
                {labels.saved(seconds)}
            </span>
        );
    }
    return (
        <span data-testid="kb-workbench-status" data-status={status} className="sr-only">
            {status}
        </span>
    );
}

/**
 * Build a renderer factory for `WorkbenchWikilinkExtension`. Mirrors the
 * slice-A pattern: a single `ReactRenderer` lives inside a
 * `position: fixed` popover `<div>` over the lifetime of one trigger,
 * positioned off the `clientRect()` callback. No tippy.js dep — the
 * popover is small and the codebase's existing convention is the
 * hand-positioned div.
 */
function createWikilinkRenderFactory(): () => WikilinkSuggestionRenderer {
    return () => {
        let renderer: ReactRenderer<WorkbenchWikilinkSuggestionListHandle> | null = null;
        let popoverEl: HTMLDivElement | null = null;

        function positionFrom(clientRect: (() => DOMRect | null) | null) {
            if (!popoverEl) return;
            const rect = clientRect?.();
            if (!rect) {
                popoverEl.style.visibility = 'hidden';
                return;
            }
            popoverEl.style.visibility = 'visible';
            popoverEl.style.top = `${rect.bottom + 4}px`;
            popoverEl.style.left = `${rect.left}px`;
        }

        function mount(props: WikilinkSuggestionRenderProps) {
            popoverEl = window.document.createElement('div');
            popoverEl.setAttribute('data-testid', 'kb-workbench-wikilink-popover');
            popoverEl.style.position = 'fixed';
            popoverEl.style.zIndex = '60';
            window.document.body.appendChild(popoverEl);
            renderer = new ReactRenderer(WorkbenchWikilinkSuggestionList, {
                editor: undefined as unknown as Editor,
                props: {
                    items: props.items,
                    query: props.query,
                    loading: props.loading,
                    onSelect: (item: WikilinkSuggestionItem) => props.command(item),
                } as Record<string, unknown>,
            });
            const element = renderer.element as unknown as HTMLElement | null;
            if (element) {
                popoverEl.appendChild(element);
            }
            positionFrom(props.clientRect);
        }

        return {
            onStart: (props) => {
                mount(props);
            },
            onUpdate: (props) => {
                if (!renderer) return;
                renderer.updateProps({
                    items: props.items,
                    query: props.query,
                    loading: props.loading,
                    onSelect: (item: WikilinkSuggestionItem) => props.command(item),
                });
                positionFrom(props.clientRect);
            },
            onKeyDown: ({ event }) => {
                if (event.key === 'Escape') {
                    return false;
                }
                return renderer?.ref?.onKeyDown(event) ?? false;
            },
            onExit: () => {
                renderer?.destroy();
                renderer = null;
                popoverEl?.remove();
                popoverEl = null;
            },
        };
    };
}

function createMentionRenderFactory(): () => MentionSuggestionRenderer {
    return () => {
        let renderer: ReactRenderer<WorkbenchMentionSuggestionListHandle> | null = null;
        let popoverEl: HTMLDivElement | null = null;

        function positionFrom(clientRect: (() => DOMRect | null) | null) {
            if (!popoverEl) return;
            const rect = clientRect?.();
            if (!rect) {
                popoverEl.style.visibility = 'hidden';
                return;
            }
            popoverEl.style.visibility = 'visible';
            popoverEl.style.top = `${rect.bottom + 4}px`;
            popoverEl.style.left = `${rect.left}px`;
        }

        function mount(props: MentionSuggestionRenderProps) {
            popoverEl = window.document.createElement('div');
            popoverEl.setAttribute('data-testid', 'kb-workbench-mention-popover');
            popoverEl.style.position = 'fixed';
            popoverEl.style.zIndex = '60';
            window.document.body.appendChild(popoverEl);
            renderer = new ReactRenderer(WorkbenchMentionSuggestionList, {
                editor: undefined as unknown as Editor,
                props: {
                    items: props.items,
                    query: props.query,
                    loading: props.loading,
                    onSelect: (item: MentionSuggestionItem) => props.command(item),
                } as Record<string, unknown>,
            });
            const element = renderer.element as unknown as HTMLElement | null;
            if (element) {
                popoverEl.appendChild(element);
            }
            positionFrom(props.clientRect);
        }

        return {
            onStart: (props) => {
                mount(props);
            },
            onUpdate: (props) => {
                if (!renderer) return;
                renderer.updateProps({
                    items: props.items,
                    query: props.query,
                    loading: props.loading,
                    onSelect: (item: MentionSuggestionItem) => props.command(item),
                });
                positionFrom(props.clientRect);
            },
            onKeyDown: ({ event }) => {
                if (event.key === 'Escape') return false;
                return renderer?.ref?.onKeyDown(event) ?? false;
            },
            onExit: () => {
                renderer?.destroy();
                renderer = null;
                popoverEl?.remove();
                popoverEl = null;
            },
        };
    };
}
