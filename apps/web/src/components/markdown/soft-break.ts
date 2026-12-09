import { Node } from '@tiptap/react';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { isHistoryTransaction } from '@tiptap/pm/history';
import { ReplaceStep } from '@tiptap/pm/transform';
// The node's name: `RepresentableEmphasis` counts a soft break as part of an emphasis run.
import { SOFT_BREAK_NODE } from './representable-emphasis';
import { HARD_BREAK_NODE, softBreakMarkdown, type MarkdownSerializerState } from './markdown-text';

/**
 * Where `pos`, a position in the document after step `stepIndex` of
 * `transactions[trIndex]`, is in the document after all of them.
 */
function inFinalDoc(
    transactions: readonly Transaction[],
    trIndex: number,
    stepIndex: number,
    pos: number,
    assoc = 1,
): number {
    let at = transactions[trIndex].mapping.slice(stepIndex + 1).map(pos, assoc);
    for (const later of transactions.slice(trIndex + 1)) at = later.mapping.map(at, assoc);
    return at;
}

/**
 * Soft breaks a change dropped from a block that is now a code block, put back
 * as the `\n` they were read from. A code block holds text only, so ProseMirror
 * deletes any other inline node when a paragraph becomes one (the toolbar's
 * code block button, ``` typed at its start) or is joined onto one
 * (Backspace), and the paragraph's lines were joined with nothing
 * (`one\ntwo` became `onetwo`). The hard break is the schema's line break
 * replacement, which ProseMirror turns into `\n` itself; the soft break cannot
 * be a second one. As on the page, no line is added at either end of the
 * code block or next to a line break already there (a soft break right after
 * a hard break). An undo or redo replays the change, `\n` included, so it is
 * left alone.
 */
function restoreSoftBreaksInCode(
    transactions: readonly Transaction[],
    state: EditorState,
): Transaction | null {
    const dropped: number[] = [];
    transactions.forEach((tr, trIndex) => {
        if (isHistoryTransaction(tr)) return;
        tr.steps.forEach((step, stepIndex) => {
            // The positions this step deletes one at a time: a soft break?
            const deleted: number[] = [];
            step.getMap().forEach((oldStart, oldEnd, newStart, newEnd) => {
                if (oldEnd - oldStart === 1 && newStart === newEnd) deleted.push(oldStart);
            });
            for (const at of deleted) {
                if (tr.docs[stepIndex].nodeAt(at)?.type.name !== SOFT_BREAK_NODE) continue;
                // Where it was, in the final document.
                dropped.push(inFinalDoc(transactions, trIndex, stepIndex, at));
            }
        });
    });
    if (dropped.length === 0) return null;
    const fix = state.tr;
    for (const point of dropped) {
        const pos = fix.mapping.map(point);
        const $pos = fix.doc.resolve(pos);
        if ($pos.parent.type.whitespace !== 'pre') continue;
        // A code block holds text only: its offsets index its text.
        const code = $pos.parent.textContent;
        const offset = $pos.parentOffset;
        if (offset === 0 || offset === code.length) continue;
        if (code[offset - 1] === '\n' || code[offset] === '\n') continue;
        fix.insertText('\n', pos);
    }
    return fix.docChanged ? fix : null;
}

/**
 * The lines of a code block that turned back into a paragraph or a heading,
 * made soft breaks: the paragraph text the code block was. ProseMirror puts
 * the schema's line break replacement, the hard break, in place of each `\n`
 * (`setBlockType`), so turning a code block off wrote every line as a hard
 * break (`one\` and a newline), and in a heading cut it off at the first line.
 * A `\n` sits in a paragraph or a heading only within that change: a step
 * that puts a hard break in place of one is the conversion, never a typed
 * hard break.
 *
 * A code block whose type alone is changed keeps its text, `\n` included: the
 * Backspace at the start of the document's first code block (`clearNodes`,
 * through `setNodeMarkup`). Each `\n` left in the text of a paragraph or a
 * heading the change touched is made a soft break too. Written as it was, an
 * empty line in it would split the paragraph, and a line it began would not
 * be escaped.
 *
 * An undo or redo replays the change, soft breaks included, so it is left
 * alone.
 */
function softBreaksFromCode(
    transactions: readonly Transaction[],
    state: EditorState,
): Transaction | null {
    const hardBreaks: number[] = [];
    const touched: Array<readonly [number, number]> = [];
    transactions.forEach((tr, trIndex) => {
        if (isHistoryTransaction(tr)) return;
        tr.steps.forEach((step, stepIndex) => {
            step.getMap().forEach((_oldStart, _oldEnd, newStart, newEnd) => {
                touched.push([
                    inFinalDoc(transactions, trIndex, stepIndex, newStart, -1),
                    inFinalDoc(transactions, trIndex, stepIndex, newEnd),
                ]);
            });
            if (!(step instanceof ReplaceStep) || step.to !== step.from + 1) return;
            const inserted = step.slice.content;
            if (inserted.childCount !== 1 || inserted.firstChild?.type.name !== HARD_BREAK_NODE) {
                return;
            }
            const before = tr.docs[stepIndex];
            if (!before.nodeAt(step.from)?.isText) return;
            if (before.textBetween(step.from, step.to) !== '\n') return;
            // Where the hard break is, in the final document.
            hardBreaks.push(inFinalDoc(transactions, trIndex, stepIndex, step.from));
        });
    });
    // Ranges overlap: a `\n` is counted once.
    const newlines = new Set<number>();
    for (const [from, to] of touched) {
        state.doc.nodesBetween(from, to, (node, pos) => {
            if (!node.isTextblock) return true;
            if (node.type.whitespace === 'pre') return false;
            node.forEach((child, offset) => {
                const text = child.text ?? '';
                for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) {
                    newlines.add(pos + 1 + offset + at);
                }
            });
            return false;
        });
    }
    if (hardBreaks.length === 0 && newlines.size === 0) return null;
    const softBreak = state.schema.nodes[SOFT_BREAK_NODE];
    const fix = state.tr;
    // A soft break takes the one position of the node or the character it
    // replaces, so no position moves.
    for (const pos of hardBreaks) {
        if (fix.doc.nodeAt(pos)?.type.name !== HARD_BREAK_NODE) continue;
        fix.replaceWith(pos, pos + 1, softBreak.create());
    }
    for (const pos of newlines) {
        if (!fix.doc.nodeAt(pos)?.isText || fix.doc.textBetween(pos, pos + 1) !== '\n') continue;
        fix.replaceWith(pos, pos + 1, softBreak.create());
    }
    return fix.docChanged ? fix : null;
}

/**
 * A single line break inside a paragraph (a Markdown "soft break"), kept as
 * its own inline node so it is written back as the `\n` it was read from.
 *
 * Without it, Tiptap reads `one\ntwo` as the text "one two" (the HTML
 * parser folds the newline into a space), so the first edit anywhere in the
 * value silently joined every line break in every paragraph, including the
 * ones the user never touched. Reading the break as a node and writing it as
 * `\n` keeps those lines byte for byte. It is neither the hard break the
 * editor makes with Shift+Enter (written `\` + newline) nor a space.
 *
 * Only the `document` variant has it: the other variants are single-line
 * values (a criterion is one line, a description is joined onto one).
 */
export const SoftBreak = Node.create({
    name: SOFT_BREAK_NODE,
    group: 'inline',
    inline: true,
    selectable: false,
    // Above the hard break's own `br` rule, which would otherwise claim it.
    parseHTML() {
        return [{ tag: 'br[data-soft-break]', priority: 100 }];
    },
    renderHTML() {
        return ['br', { 'data-soft-break': '' }];
    },
    renderText() {
        return '\n';
    },
    addProseMirrorPlugins() {
        return [
            new Plugin({
                key: new PluginKey('softBreakInCode'),
                appendTransaction: (transactions, _oldState, state) =>
                    restoreSoftBreaksInCode(transactions, state),
            }),
            new Plugin({
                key: new PluginKey('softBreakFromCode'),
                appendTransaction: (transactions, _oldState, state) =>
                    softBreaksFromCode(transactions, state),
            }),
        ];
    },
    addStorage() {
        return {
            markdown: {
                serialize(
                    state: MarkdownSerializerState,
                    _node: ProseMirrorNode,
                    parent: ProseMirrorNode,
                    index: number,
                ) {
                    const text = softBreakMarkdown(parent, index);
                    if (text) state.write(text);
                },
                parse: {
                    // Markdown-it writes a soft break as a bare newline, which the
                    // HTML parser would fold into a space: mark it instead.
                    setup(md: { renderer: { rules: Record<string, (() => string) | undefined> } }) {
                        md.renderer.rules.softbreak = () => '<br data-soft-break>';
                    },
                },
            },
        };
    },
});
