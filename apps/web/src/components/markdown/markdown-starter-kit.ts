import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Node } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { HARD_BREAK_NODE, hardBreakMarkdown, type MarkdownSerializerState } from './markdown-text';

/**
 * StarterKit with its hard break (Shift+Enter) written by
 * {@link hardBreakMarkdown}, so a hard break in a heading keeps the heading
 * whole. Used by the rich fields (`rich-markdown.ts`) and the KB workbench
 * editor (`kb/workbench/TiptapEditor`), configured as StarterKit is.
 *
 * StarterKit does not export its hard break, and a second node named
 * `hardBreak` would make Tiptap warn and keep only one of them: the one it
 * configures is extended with the writer instead.
 */
export const MarkdownStarterKit = StarterKit.extend({
    addExtensions() {
        return (this.parent?.() ?? []).map((extension) => {
            if (extension.name !== HARD_BREAK_NODE) return extension;
            return (extension as Node).extend({
                addStorage() {
                    return {
                        markdown: {
                            serialize(
                                state: MarkdownSerializerState,
                                _node: ProseMirrorNode,
                                parent: ProseMirrorNode,
                                index: number,
                            ) {
                                const markdown = hardBreakMarkdown(parent, index);
                                if (markdown) state.write(markdown);
                            },
                        },
                    };
                },
            });
        });
    },
});
