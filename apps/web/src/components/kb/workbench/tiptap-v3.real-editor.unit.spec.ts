// Tiptap 3 migration (Gauzy Ever Works #363) — the editor specs mock Tiptap
// away, so this one builds a REAL editor with the workbench's extension set
// and pins the behaviour the v2 → v3 move could silently change.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/react';
import { Selection } from '@tiptap/pm/state';
import Placeholder from '@tiptap/extension-placeholder';
import Typography from '@tiptap/extension-typography';
import { Markdown } from 'tiptap-markdown';
import { WorkbenchWikilinkExtension } from './extensions/wikilink-suggestion';
import { createWorkbenchMentionExtension } from './extensions/mention-suggestion';
import { MarkdownLink } from '@/components/markdown/markdown-link';
import { MarkdownStarterKit } from '@/components/markdown/markdown-starter-kit';
import { MarkdownText } from '@/components/markdown/markdown-text';
import { RepresentableEmphasis, renderedWords } from '@/components/markdown/representable-emphasis';

const noopRenderer = () => ({
    onStart: () => undefined,
    onUpdate: () => undefined,
    onKeyDown: () => false,
    onExit: () => undefined,
});

function markdownOf(editor: Editor): string {
    const storage = editor.storage as unknown as Record<string, { getMarkdown?: () => string }>;
    return storage.markdown?.getMarkdown?.() ?? '';
}

const editors: Editor[] = [];

/** The same extension list `TiptapEditor` builds (renderers stubbed). */
function makeEditor(content: string, onUpdate?: () => void): Editor {
    const editor = new Editor({
        element: document.createElement('div'),
        extensions: [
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
            Placeholder.configure({ placeholder: 'Write…' }),
            Typography,
            Markdown.configure({ html: false, breaks: true, transformPastedText: true }),
            RepresentableEmphasis,
            WorkbenchWikilinkExtension.configure({ workId: 'w1', render: noopRenderer }),
            createWorkbenchMentionExtension({ workId: 'w1', render: noopRenderer }),
        ],
        content,
        ...(onUpdate ? { onUpdate } : {}),
    });
    editors.push(editor);
    return editor;
}

afterEach(() => {
    while (editors.length) editors.pop()?.destroy();
    vi.restoreAllMocks();
});

describe('Tiptap 3 workbench editor (real, unmocked)', () => {
    it('loads the extension set without a duplicate-extension warning', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const editor = makeEditor('# Title');
        const names = editor.extensionManager.extensions.map((extension) => extension.name);
        expect(names.filter((name) => name === 'link')).toHaveLength(1);
        // Kept off for v2 parity (see TiptapEditor).
        expect(names).not.toContain('underline');
        expect(names).not.toContain('trailingNode');
        expect(names).toContain('kbWorkbenchMention');
        expect(names).toContain('kbWorkbenchWikilink');
        const tiptapWarnings = warn.mock.calls.filter((call) => String(call[0]).includes('tiptap'));
        expect(tiptapWarnings).toEqual([]);
    });

    it('round-trips markdown through tiptap-markdown 0.9', () => {
        const body = '# Title\n\nSome **bold** and [a link](https://ever.works).\n\n- one\n- two';
        const editor = makeEditor(body);
        expect(markdownOf(editor)).toBe(body);
    });

    it('does not emit an update on load', () => {
        const onUpdate = vi.fn();
        makeEditor('Intro\n\n## Ends with a heading', onUpdate);
        expect(onUpdate).not.toHaveBeenCalled();
    });

    it('swaps the document silently with setContent(…, { emitUpdate: false })', () => {
        const onUpdate = vi.fn();
        const editor = makeEditor('first', onUpdate);
        editor.commands.setContent('second doc', { emitUpdate: false });
        expect(onUpdate).not.toHaveBeenCalled();
        expect(markdownOf(editor)).toBe('second doc');
        editor.commands.setContent('third doc');
        expect(onUpdate).toHaveBeenCalledTimes(1);
    });

    /** Select `[from, to)` of the first paragraph's text and toggle a mark on it. */
    function markRange(
        editor: Editor,
        from: number,
        to: number,
        mark: 'bold' | 'italic' | 'strike',
    ) {
        editor
            .chain()
            .setTextSelection({ from: from + 1, to: to + 1 })
            .toggleMark(mark)
            .run();
    }

    // tiptap-markdown 0.9 wrote a stray delimiter for emphasis Markdown cannot
    // express as shown; `RepresentableEmphasis` trims or drops it instead.
    it('bolding the final "." of a sentence saves no stray `**`', () => {
        const editor = makeEditor('Then celebrate.');
        markRange(editor, 14, 15, 'bold');
        expect(markdownOf(editor)).toBe('Then celebrate.');
    });

    it('trims emphasis at the start of the text instead of skipping the fix', () => {
        const editor = makeEditor('Ship it. Then (maybe) celebrate!');
        markRange(editor, 0, 15, 'bold');
        expect(markdownOf(editor)).toBe('**Ship it. Then** (maybe) celebrate!');
    });

    it.each(['bold', 'italic', 'strike'] as const)(
        'never saves a stray delimiter, whatever is marked %s',
        (mark) => {
            const text = 'Ship it. Then (maybe) celebrate!';
            const editor = makeEditor(text);
            const start = editor.getJSON();
            for (let from = 0; from < text.length; from += 1) {
                for (let to = from + 1; to <= text.length; to += 1) {
                    if (mark !== 'bold' && to - from > 3 && from !== 0 && to !== text.length)
                        continue;
                    editor.commands.setContent(start, { emitUpdate: false });
                    markRange(editor, from, to, mark);
                    const out = markdownOf(editor);
                    expect(
                        renderedWords(out),
                        `${mark} ${from}..${to}: ${JSON.stringify(out)}`,
                    ).toBe(text);
                }
            }
        },
    );

    it('keeps emphasis next to a mention (the mention writes its own token)', () => {
        const editor = makeEditor('Ask now');
        editor
            .chain()
            .setTextSelection(editor.state.doc.content.size - 1)
            .insertContent([
                { type: 'text', text: ' ' },
                { type: 'kbWorkbenchMention', attrs: { id: 'a1', label: 'Ana', kind: 'agent' } },
                { type: 'text', text: ' ' },
            ])
            .run();
        markRange(editor, 0, 3, 'bold');
        expect(markdownOf(editor).startsWith('**Ask** now')).toBe(true);
    });

    it('keeps a bold range that has a mention inside it (the mention writes its own token)', () => {
        const editor = makeEditor('Ask now');
        editor
            .chain()
            .setTextSelection(4)
            .insertContent([
                { type: 'kbWorkbenchMention', attrs: { id: 'a1', label: 'Ana', kind: 'agent' } },
                { type: 'text', text: ' ' },
            ])
            .run();
        const end = editor.state.doc.content.size - 1;
        editor.chain().setTextSelection({ from: 1, to: end }).toggleMark('bold').run();
        const out = markdownOf(editor);
        // Emphasis kept on the words around the mention, and no `*` left as text.
        expect(out).toContain('**Ask');
        expect(renderedWords(out)).not.toContain('*');
    });

    it('a document swap (`emitUpdate: false`) is not repaired: loading is not an edit', () => {
        const editor = makeEditor('first');
        const before = editor.state.doc;
        editor.commands.setContent('**Bold** start and _it_.', { emitUpdate: false });
        expect(editor.state.doc.eq(before)).toBe(false);
        expect(markdownOf(editor)).toBe('**Bold** start and *it*.');
    });

    it('loading a document is still not an edit', () => {
        const onUpdate = vi.fn();
        makeEditor('**Bold** start, _it_ and ~~gone~~.', onUpdate);
        expect(onUpdate).not.toHaveBeenCalled();
    });

    // The rich fields' text writer (`markdown-text.ts`): tiptap-markdown wrote
    // every `<` and `>` as an entity and every `&` as it is.
    it('saves a typed <, > and & as typed, escaped only where Markdown would read them otherwise', () => {
        const typed = 'Latency < 200 ms, A -> B, AT&T, keep <b> and &lt; as text';
        const editor = makeEditor('');
        editor.view.dispatch(editor.state.tr.insertText(typed, 1));
        const out = markdownOf(editor);
        expect(out).toBe('Latency < 200 ms, A -> B, AT&T, keep &lt;b> and &amp;lt; as text');
        expect(makeEditor(out).state.doc.textContent).toBe(typed);
    });

    it("leaves another paragraph's < and > as written when one is edited", () => {
        const editor = makeEditor('p95 < 200 ms\n\nx > y');
        editor.view.dispatch(editor.state.tr.insertText('!', editor.state.doc.content.size - 1));
        expect(markdownOf(editor)).toBe('p95 < 200 ms\n\nx > y!');
    });

    it('escapes a > that starts a line, after a line break too', () => {
        const editor = makeEditor('one');
        editor
            .chain()
            .setTextSelection(editor.state.doc.content.size - 1)
            .setHardBreak()
            .run();
        editor.view.dispatch(editor.state.tr.insertText('> two'));
        expect(markdownOf(editor)).toBe('one\\\n&gt; two');
    });

    /** `typed` on a new line a hard break (Shift+Enter) begins at the end of `before`. */
    function typeAfterHardBreak(before: string, typed: string): Editor {
        const editor = makeEditor(before);
        editor
            .chain()
            .setTextSelection(Selection.atEnd(editor.state.doc).from)
            .setHardBreak()
            .run();
        editor.view.dispatch(editor.state.tr.insertText(typed));
        return editor;
    }

    // The rich fields' line-start escape (`markdown-text.ts`): a line a hard
    // break begins was saved as typed, so `# two` came back as a heading.
    it.each([
        ['a heading', 'one', '# two', 'one\\\n\\# two'],
        ['a bullet', 'one', '- two', 'one\\\n\\- two'],
        ['a plus bullet', 'one', '+ two', 'one\\\n\\+ two'],
        ['an ordered item', 'one', '1. two', 'one\\\n1\\. two'],
        ['an ordered item written 1)', 'one', '1) two', 'one\\\n1\\) two'],
        ['a setext underline (-)', 'one', '---', 'one\\\n\\---'],
        ['a setext underline (=)', 'one', '===', 'one\\\n\\==='],
        ['a table delimiter row', 'a | b', '| --- | --- |', 'a | b\\\n\\| --- | --- |'],
        ['a heading in a quote', '> a', '# two', '> a\\\n> \\# two'],
        ['a bullet in a list item', '- a', '- two', '- a\\\n  \\- two'],
    ])('escapes %s typed on a line a hard break begins', (_name, before, typed, written) => {
        const editor = typeAfterHardBreak(before, typed);
        const out = markdownOf(editor);
        expect(out).toBe(written);
        // Read back, it is the same document: the hard break, then the line as typed.
        expect(makeEditor(out).getJSON()).toEqual(editor.getJSON());
    });

    // The shared link writer (`markdown-link.ts`): markdown-it rewrote an address
    // as it read it, so `|` came back as `%7C` (and an autolink holding one as
    // `[address](address)`), and a space between < and > as `%20`.
    it('keeps a link address as written, in a link, an autolink and between < and >', () => {
        const body =
            'See [x](https://a.example/p?q=a|b), <https://a.example/p?q=a|b> and [doc](<My Doc.md>)';
        const editor = makeEditor(body);
        editor.view.dispatch(editor.state.tr.insertText('Now ', 1));
        const out = markdownOf(editor);
        expect(out).toBe(`Now ${body}`);
        expect(makeEditor(out).getJSON()).toEqual(editor.getJSON());
    });

    it('writes an autolink as its address, a ~ or _ in it unescaped', () => {
        const body = 'See <https://ever.works/~team/_x>';
        const editor = makeEditor(body);
        editor.view.dispatch(editor.state.tr.insertText('Now ', 1));
        expect(markdownOf(editor)).toBe(`Now ${body}`);
    });

    // As prosemirror-markdown decides: an autolink only when the link is the
    // text's innermost mark (here bold is), else `[text](address)`.
    it('writes a bold link whose text is its address as [text](address)', () => {
        const editor = makeEditor('See **<https://ever.works>** end');
        editor.view.dispatch(editor.state.tr.insertText('Now ', 1));
        const out = markdownOf(editor);
        expect(out).toBe('Now See [**https://ever.works**](https://ever.works) end');
        expect(makeEditor(out).getJSON()).toEqual(editor.getJSON());
    });

    // Shift+Enter in a heading wrote `\` and a newline, which ends a heading.
    it('writes a hard break in a heading as a space, keeping the heading whole', () => {
        const editor = makeEditor('# One\n\nnext');
        editor.chain().setTextSelection(4).setHardBreak().run();
        editor.view.dispatch(editor.state.tr.insertText('two'));
        const out = markdownOf(editor);
        expect(out).toBe('# One two\n\nnext');
        expect(makeEditor(out).getJSON()).toEqual({
            type: 'doc',
            content: [
                {
                    type: 'heading',
                    attrs: { level: 1 },
                    content: [{ type: 'text', text: 'One two' }],
                },
                { type: 'paragraph', content: [{ type: 'text', text: 'next' }] },
            ],
        });
    });

    // A ` #` run at the end of a heading is its closing sequence in Markdown:
    // a heading typed `C #` was saved as `# C #` and came back as "C".
    it.each([
        ['C #', '# C \\#'],
        ['Issue ##', '# Issue \\##'],
        ['#', '# \\#'],
    ])('escapes the # run that ends a heading typed %j', (typed, written) => {
        const editor = makeEditor('# x\n\nnext');
        editor.view.dispatch(editor.state.tr.insertText(typed, 1, 2));
        const out = markdownOf(editor);
        expect(out).toBe(`${written}\n\nnext`);
        expect(makeEditor(out).getJSON()).toEqual(editor.getJSON());
    });

    it('escapes a # typed after a hard break at the end of a heading', () => {
        const editor = makeEditor('# One');
        editor.chain().setTextSelection(4).setHardBreak().run();
        editor.view.dispatch(editor.state.tr.insertText('#'));
        const out = markdownOf(editor);
        expect(out).toBe('# One \\#');
        expect(makeEditor(out).state.doc.firstChild?.textContent).toBe('One #');
    });

    it.each(['# C#', '# C # and more', '# **One #**', '# C \\#'])(
        'keeps the heading %j byte for byte when the paragraph after it is edited',
        (heading) => {
            const editor = makeEditor(`${heading}\n\nnext`);
            editor.view.dispatch(
                editor.state.tr.insertText('!', editor.state.doc.content.size - 1),
            );
            expect(markdownOf(editor)).toBe(`${heading}\n\nnext!`);
        },
    );

    it.each([
        ['a dash before a number', 'one', '-5 degrees', 'one\\\n-5 degrees'],
        ['an ordered item not numbered 1', 'one', '2. two', 'one\\\n2. two'],
        [
            'a delimiter-like row with fewer cells than the line above',
            'a | b',
            '| --- |',
            'a | b\\\n| --- |',
        ],
    ])(
        'writes %s on a line a hard break begins as typed (it starts no block)',
        (_name, before, typed, written) => {
            const editor = typeAfterHardBreak(before, typed);
            const out = markdownOf(editor);
            expect(out).toBe(written);
            expect(makeEditor(out).getJSON()).toEqual(editor.getJSON());
        },
    );
});
