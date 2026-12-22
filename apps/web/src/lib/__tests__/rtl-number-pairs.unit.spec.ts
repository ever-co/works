import { describe, expect, it } from 'vitest';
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

function pairsReadBackwards(message: string): string[] {
    return [...message.matchAll(JOINED_PAIR)]
        .filter((match) => match[1] !== KEPT_TOGETHER)
        .map((match) => match[0]);
}

function messagesWithBackwardPairs(node: AbstractIntlMessages, prefix = ''): string[] {
    return Object.entries(node).flatMap(([key, value]) => {
        const path = prefix ? `${prefix}.${key}` : key;
        if (typeof value !== 'string') {
            return messagesWithBackwardPairs(value, path);
        }
        if (pairsReadBackwards(value).length === 0) {
            return [];
        }
        return [`${path}: ${value}`];
    });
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

    it.each([...RTL_LOCALES])('%s keeps every pair of values in reading order', (locale) => {
        expect(messagesWithBackwardPairs(readLocaleBundle(locale))).toEqual([]);
    });
});
