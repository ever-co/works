import { describe, expect, it } from 'vitest';
import { localeNames, rawText, readLocaleBundle } from './locale-messages';

/** The texts a component shows when an answer brings none, or when a list has nothing to show. */
const FALLBACK_TEXTS = [
    'common.ui.listLoadFailed',
    'common.ui.noMatches',
    'common.ui.nothingToChoose',
    'common.ui.customValue',
    'common.ui.setValue',
    'common.promptComposer.dropHint',
    'dashboard.listLoadFailed.works',
    'dashboard.listLoadFailed.agents',
    'dashboard.listLoadFailed.teams',
    'dashboard.listLoadFailed.orgChart',
    'dashboard.listLoadFailed.templates',
    'dashboard.listLoadFailed.hint',
    'dashboard.memoryPage.review.loadFailed',
    'dashboard.memoryPage.review.loadFailedHint',
    'dashboard.tasksPage.board.transitionFailed',
    'dashboard.tasksPage.detail.postFailed',
    'dashboard.workCreation.import.repositorySelector.noDescription',
    'dashboard.workDetail.kb.workbench.contextMenu.copyFailed',
    'dashboard.workDetail.kb.workbench.contextMenu.duplicateFailed',
    'dashboard.workDetail.kb.workbench.contextMenu.updateFailed',
    'dashboard.workDetail.kb.workbench.history.failed',
] as const;

const TRANSLATED_LOCALES = localeNames().filter((locale) => locale !== 'en');

function ownText(locale: string, key: string): unknown {
    let node: unknown = readLocaleBundle(locale);
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
    }
    return node;
}

describe('the texts a component falls back to', () => {
    it.each(TRANSLATED_LOCALES)('are all translated in %s', (locale) => {
        const english = FALLBACK_TEXTS.filter((key) => {
            const text = ownText(locale, key);
            return typeof text !== 'string' || text === rawText('en', key);
        });
        expect(english).toEqual([]);
    });

    it.each(TRANSLATED_LOCALES)('name the search in %s', (locale) => {
        expect(ownText(locale, 'common.ui.noMatches')).toContain('{query}');
    });
});
