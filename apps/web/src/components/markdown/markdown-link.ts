import Link, { type LinkOptions } from '@tiptap/extension-link';
import type { Mark, Node as ProseMirrorNode } from '@tiptap/pm/model';
import { startsCharacterReference, type MarkdownSerializerState } from './markdown-text';

/**
 * A link's address in the rich fields (`rich-markdown.ts`) and the KB
 * workbench editor (`kb/workbench/TiptapEditor`): read as written, and written
 * back so it reads the same.
 *
 * markdown-it, which `tiptap-markdown` reads Markdown with, rewrites an
 * address as it reads it (`normalizeLink`): a character a URL does not keep
 * as it is gets percent-encoded (`|` became `%7C`, `é` `%C3%A9`, a space
 * `%20`) and a host outside ASCII is turned into punycode. The editor took the
 * rewritten address for the link's, so a save changed it:
 * `[x](https://a.example/?q=a|b)` came back as `[x](https://a.example/?q=a%7Cb)`.
 * The page keeps an address as written (it encodes it only in the HTML), so
 * the round-trip guard took the two for different links, and a value with
 * such a link opened in Markdown mode.
 */

/** What markdown-it's link rules call to read an address. */
interface LinkReader {
    normalizeLink(url: string): string;
    validateLink(url: string): boolean;
}

/** markdown-it instances that already read addresses as written. */
const readingAsWritten = new WeakSet<object>();

/**
 * The address as a browser reads it: its URL parser drops every tab and line
 * break, and spaces and control characters at either end.
 */
function asBrowserReads(url: string): string {
    const kept = url.replace(/[\t\n\r]/g, '');
    let start = 0;
    let end = kept.length;
    while (start < end && kept[start] <= ' ') start += 1;
    while (end > start && kept[end - 1] <= ' ') end -= 1;
    return kept.slice(start, end);
}

/**
 * Makes `md` read a link's address as written: Markdown's backslash escapes
 * and character references are read (`[x](a\)b)` links to `a)b`), nothing else
 * is changed.
 *
 * Which links are allowed is still markdown-it's decision (a `javascript:`
 * link stays text), made on the address it would have made, as before (its
 * link rules call `validateLink(normalizeLink(address))`), and now also on
 * the address as a browser reads it: the encoding no longer hides a
 * `jav&#9;ascript:` link (a tab, which a browser drops).
 */
export function readLinkAddressesAsWritten(md: LinkReader): void {
    if (readingAsWritten.has(md)) return;
    readingAsWritten.add(md);
    const { normalizeLink, validateLink } = md;
    md.normalizeLink = (url) => url;
    md.validateLink = (url) =>
        validateLink.call(md, normalizeLink.call(md, url)) &&
        validateLink.call(md, asBrowserReads(url));
}

/** ASCII punctuation: what a backslash escapes in Markdown. */
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;

/** A space or an ASCII control character: not in an address written as it is. */
function hasSpaceOrControl(text: string): boolean {
    return [...text].some((char) => char <= ' ' || char === '\u007f');
}

/**
 * Is every `(` of `href` closed by a `)` after it, at most 32 deep? Such
 * parentheses can stay as they are in an address (both parsers allow 32).
 */
function balancedParentheses(href: string): boolean {
    let depth = 0;
    for (const char of href) {
        if (char === '(') depth += 1;
        else if (char === ')') depth -= 1;
        if (depth < 0 || depth > 32) return false;
    }
    return depth === 0;
}

/**
 * `href` as the address of a Markdown link, `[text](here)`, written as it is
 * where Markdown reads it back the same (`?q=a|b`, `café`, `Mercury_(planet)`):
 *  - a `\` before ASCII punctuation or at the end, and a `&` that starts a
 *    character reference, are escaped (`\\`, `\&`): read as written, they
 *    would be an escape or a reference;
 *  - an address with a space or a control character is written between `<`
 *    and `>`, its `<` and `>` escaped (a line ending cannot be written there:
 *    it is percent-encoded);
 *  - otherwise a leading `<` is escaped (it would open `<…>`), and every
 *    parenthesis when they are not balanced.
 */
export function linkDestination(href: string): string {
    const escaped = href.replace(/[\\&]/g, (char: string, at: number) => {
        if (char === '&') return startsCharacterReference(href, at) ? '\\&' : '&';
        const next = href[at + 1];
        return next === undefined || ASCII_PUNCTUATION.test(next) ? '\\\\' : '\\';
    });
    if (hasSpaceOrControl(href)) {
        return `<${escaped.replace(/[<>]/g, '\\$&').replace(/[\r\n]/g, encodeURIComponent)}>`;
    }
    const opened = escaped.replace(/^</, '\\<');
    return balancedParentheses(href) ? opened : opened.replace(/[()]/g, '\\$&');
}

/** A URI autolink's scheme, as markdown-it and CommonMark read it. */
const AUTOLINK_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]{1,31}:/;

/**
 * Can the link mark on the child at `index` of `parent` be written as an
 * `<address>` autolink? As prosemirror-markdown decides (no title, the link's
 * whole text is its address), and only for an address an autolink can hold.
 */
function writesAsAutolink(mark: Mark, parent: ProseMirrorNode, index: number): boolean {
    const { href, title } = mark.attrs as { href: string; title?: string | null };
    if (title || !AUTOLINK_SCHEME.test(href) || /[<>]/.test(href) || hasSpaceOrControl(href)) {
        return false;
    }
    const content = parent.child(index);
    const innermost = content.marks[content.marks.length - 1];
    if (!content.isText || content.text !== href || innermost !== mark) return false;
    return index === parent.childCount - 1 || !mark.isInSet(parent.child(index + 1).marks);
}

export interface MarkdownLinkOptions extends LinkOptions {
    /**
     * Write a link whose text is its address as an `<address>` autolink, as
     * `tiptap-markdown` did (the KB editor), instead of `[address](address)`.
     */
    autolinks: boolean;
}

/**
 * The link mark of both editors, with its address read as written
 * ({@link readLinkAddressesAsWritten}) and written by {@link linkDestination}.
 *
 * The rich fields always write `[text](address)`: an autolink is not MDX (the
 * directory site compiles an item body as MDX). The KB editor keeps writing a
 * link whose text is its address as `<address>` (`autolinks`), as it did.
 *
 * In a table cell, each `|` is escaped after the address's own escapes: GFM
 * splits the row at it before the link is read (`markdown-table.ts`).
 */
export const MarkdownLink = Link.extend<MarkdownLinkOptions>({
    addOptions() {
        return { ...(this.parent?.() as LinkOptions), autolinks: false };
    },
    addStorage() {
        const { autolinks } = this.options;
        return {
            ...this.parent?.(),
            markdown: {
                serialize: {
                    open(
                        state: MarkdownSerializerState,
                        mark: Mark,
                        parent: ProseMirrorNode,
                        index: number,
                    ) {
                        state.inAutolink = autolinks && writesAsAutolink(mark, parent, index);
                        return state.inAutolink ? '<' : '[';
                    },
                    close(state: MarkdownSerializerState, mark: Mark) {
                        if (state.inAutolink) {
                            state.inAutolink = false;
                            return '>';
                        }
                        const { href, title } = mark.attrs as {
                            href: string;
                            title?: string | null;
                        };
                        const escapedTitle = title ? ` "${title.replace(/"/g, '\\"')}"` : '';
                        const markdown = `](${linkDestination(href)}${escapedTitle})`;
                        return state.inTable ? markdown.replace(/\|/g, '\\|') : markdown;
                    },
                    mixable: true,
                },
                parse: { setup: readLinkAddressesAsWritten },
            },
        };
    },
});
