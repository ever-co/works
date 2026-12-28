import { BookOpen } from 'lucide-react';
import { helpSectionMessageKey } from '@/components/help/help-section-label';
import {
    foldForSearch,
    HELP_SEARCH_MIN_CHARS,
    rankHelpArticles,
    type HelpSearchResult,
} from '@/lib/help/help-search';
import type { HelpArticleMeta } from '@/lib/help/help-types';
import type { PaletteRow, PaletteSection } from './sections';
import type { PaletteTranslator } from './types';

/** Help rows of the palette: the manual never outweighs what is in the workspace. */
export const PALETTE_HELP_ROWS = 3;

const HELP = 'dashboard.helpCenter';

function bestFirst(results: readonly HelpSearchResult[]): HelpSearchResult[] {
    return [...results].sort((a, b) => b.score - a.score);
}

/** The article when it holds every word, with the average score of the words. */
function matchEveryWord(
    article: HelpArticleMeta,
    words: readonly string[],
): HelpSearchResult | null {
    const matches: HelpSearchResult[] = [];
    for (const word of words) {
        const [match] = rankHelpArticles({ query: word, articles: [article] }).results;
        if (!match) return null;
        matches.push(match);
    }
    const total = matches.reduce((sum, match) => sum + match.score, 0);
    const heading = matches.find((match) => match.heading !== null)?.heading ?? null;
    return { article, heading, score: total / matches.length, documentsCurrentScreen: false };
}

function rankByEveryWord(query: string, articles: readonly HelpArticleMeta[]): HelpSearchResult[] {
    const words = foldForSearch(query)
        .split(' ')
        .filter((word) => word.length >= HELP_SEARCH_MIN_CHARS);
    if (words.length < 2) return [];
    const results: HelpSearchResult[] = [];
    for (const article of articles) {
        const result = matchEveryWord(article, words);
        if (result) results.push(result);
    }
    return results;
}

/**
 * The articles that fit the words best. They are ranked as in the help panel; when no article
 * holds the words as they were typed, one that holds each of them counts too.
 */
export function findHelpArticles(
    query: string,
    articles: readonly HelpArticleMeta[],
): HelpSearchResult[] {
    const asTyped = rankHelpArticles({ query, articles }).results;
    const results = asTyped.length > 0 ? asTyped : rankByEveryWord(query, articles);
    return bestFirst(results).slice(0, PALETTE_HELP_ROWS);
}

function helpRow(t: PaletteTranslator, { article, heading }: HelpSearchResult): PaletteRow {
    const section = t(`${HELP}.${helpSectionMessageKey(article.section)}`);
    return {
        key: `help:${article.id}`,
        icon: BookOpen,
        title: article.title,
        subtitle: heading?.text ?? section,
        badge: null,
        action: { type: 'helpArticle', articleId: article.id, headingId: heading?.id ?? null },
        filter: null,
    };
}

/** The "Help" group for a query, or null when the manual says nothing about it. */
export function helpSection(
    t: PaletteTranslator,
    query: string,
    articles: readonly HelpArticleMeta[],
): PaletteSection | null {
    const results = findHelpArticles(query, articles);
    if (results.length === 0) return null;
    return {
        key: 'help',
        kind: 'help',
        heading: t(`${HELP}.title`),
        total: null,
        rows: results.map((result) => helpRow(t, result)),
    };
}
