import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { AbstractIntlMessages } from 'next-intl';
import { RTL_LOCALES } from '../constants';
import { readLocaleBundle } from './locale-messages';

/**
 * In right-to-left text the bidi algorithm keeps two numbers together only when
 * a bare slash joins them ("54/500"). With spaces around the slash, or with a
 * dash, it lays them out right to left, so the description counter "54 / 500"
 * showed as "500 / 54" on an Arabic page. After Arabic letters the digits count
 * as Arabic numbers, which a hyphen does not join either, so a range is written
 * with words in these bundles ("{from} إلى {to}", "{from} עד {to}"). An em
 * dash sets two phrases apart ("{name} — {steps}"), so it is left alone.
 */
const JOINED_PAIR = /\{\w+\}(\s*[/\-\u2010-\u2013]\s*)\{\w+\}/g;
const KEPT_TOGETHER = '/';

/** A range written with digits, "(1–5)". */
const DIGIT_RANGE = /\d\s*[\-\u2010-\u2013]\s*\d/;
/** Names with a dash of their own. A Latin word stands before the digits, which keeps them in order. */
const NAMES_WITH_A_DASH = /ISO 3166-1|x86-64/g;

function pairsReadBackwards(message: string): string[] {
    return [...message.matchAll(JOINED_PAIR)]
        .filter((match) => match[1] !== KEPT_TOGETHER)
        .map((match) => match[0]);
}

function hasBackwardRange(message: string): boolean {
    return DIGIT_RANGE.test(message.replace(NAMES_WITH_A_DASH, ''));
}

function messagesWithBackwardPairs(node: AbstractIntlMessages, prefix = ''): string[] {
    return Object.entries(node).flatMap(([key, value]) => {
        const path = prefix ? `${prefix}.${key}` : key;
        if (typeof value !== 'string') {
            return messagesWithBackwardPairs(value, path);
        }
        const readsInOrder = pairsReadBackwards(value).length === 0 && !hasBackwardRange(value);
        if (readsInOrder) {
            return [];
        }
        return [`${path}: ${value}`];
    });
}

/*
 * The same holds for two values a component writes with a spaced slash
 * (`{currentPage} / {totalPages}`): on an Arabic or Hebrew page they swap
 * unless a `<bdi dir="ltr">` isolates them.
 */
// Vitest's root is `apps/web` (see vitest.config.ts).
const SOURCE_DIR = resolve(process.cwd(), 'src');
const MARKUP_PAIR = /\{[^{}\n]+\}[ \t]+\/(?:[ \t]+|\{' '\}\s+)\{[^{}\n]+\}/g;
const LEFT_TO_RIGHT_OPEN = '<bdi dir="ltr">';
const LEFT_TO_RIGHT_CLOSE = '</bdi>';

function componentFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
            return componentFiles(path);
        }
        const isComponent = path.endsWith('.tsx') && !path.includes('.spec.');
        if (!isComponent) {
            return [];
        }
        return [path];
    });
}

function isInsideLeftToRight(source: string, index: number): boolean {
    const opened = source.lastIndexOf(LEFT_TO_RIGHT_OPEN, index);
    if (opened === -1) {
        return false;
    }
    return source.lastIndexOf(LEFT_TO_RIGHT_CLOSE, index) < opened;
}

function isInComment(source: string, index: number): boolean {
    const lineStart = source.lastIndexOf('\n', index) + 1;
    const before = source.slice(lineStart, index).trimStart();
    const continuesBlockComment = before.startsWith('*');
    const isLineComment = before.startsWith('//');
    const opensBlockComment = before.lastIndexOf('/*') > before.lastIndexOf('*/');
    return continuesBlockComment || isLineComment || opensBlockComment;
}

function pairsOutsideIsolate(source: string): string[] {
    return [...source.matchAll(MARKUP_PAIR)]
        .filter((match) => !isInComment(source, match.index))
        .filter((match) => !isInsideLeftToRight(source, match.index))
        .map((match) => match[0]);
}

describe('number pairs in right-to-left locales', () => {
    it('reads a spaced slash and any dash between two values as backwards', () => {
        expect(pairsReadBackwards('{count} / {max}')).toEqual(['{count} / {max}']);
        expect(pairsReadBackwards('عرض {from}-{to} من {total}')).toEqual(['{from}-{to}']);
        expect(pairsReadBackwards('{min}–{max} טוקנים')).toEqual(['{min}–{max}']);
        expect(pairsReadBackwards('{start} – {end}')).toEqual(['{start} – {end}']);
    });

    it('keeps a bare slash and words between two values', () => {
        expect(pairsReadBackwards('{count}/{max}')).toEqual([]);
        expect(pairsReadBackwards('{owner}/{repo}')).toEqual([]);
        expect(pairsReadBackwards('عرض {from} إلى {to} من {total}')).toEqual([]);
        expect(pairsReadBackwards('{type}: {name}')).toEqual([]);
        expect(pairsReadBackwards('{name} — {steps}')).toEqual([]);
    });

    it('reads a dash between two digits as backwards, except inside a name', () => {
        expect(hasBackwardRange('الحد الأقصى (1–5)')).toBe(true);
        expect(hasBackwardRange('עד (10 - 3600)')).toBe(true);
        expect(hasBackwardRange('الحد الأقصى (1 إلى 5)')).toBe(false);
        expect(hasBackwardRange('البلد (ISO 3166-1)')).toBe(false);
    });

    it.each([...RTL_LOCALES])('%s keeps every pair of values in reading order', (locale) => {
        expect(messagesWithBackwardPairs(readLocaleBundle(locale))).toEqual([]);
    });

    it('finds a markup pair only outside a left-to-right isolate', () => {
        expect(pairsOutsideIsolate('<span>{done} / {total}</span>')).toEqual(['{done} / {total}']);
        expect(pairsOutsideIsolate('<bdi dir="ltr">{done} / {total}</bdi>')).toEqual([]);
        expect(pairsOutsideIsolate("<p>{done} /{' '}\n{total}</p>")).toEqual([
            "{done} /{' '}\n{total}",
        ]);
        expect(pairsOutsideIsolate('<span>{owner}/{repo}</span>')).toEqual([]);
        expect(pairsOutsideIsolate(' * `{count} / {max}` in a comment')).toEqual([]);
        expect(pairsOutsideIsolate('{/* {count} / {max} */}')).toEqual([]);
        expect(pairsOutsideIsolate('{/* note */} <span>{a} / {b}</span>')).toEqual(['{a} / {b}']);
    });

    it('isolates every pair of values a component writes with a spaced slash', () => {
        const pairs = componentFiles(SOURCE_DIR).flatMap((file) => {
            const where = relative(SOURCE_DIR, file);
            return pairsOutsideIsolate(readFileSync(file, 'utf8')).map(
                (pair) => `${where}: ${pair}`,
            );
        });
        expect(pairs).toEqual([]);
    });
});
