import { expect, it } from 'vitest';
import { describeAreaStrings } from './area-strings';
import { rawText } from './locale-messages';

/** Goals: the list, the form of a new Goal and the page of one Goal. */
describeAreaStrings({
    name: 'Goals list',
    root: 'dashboard.goalsPage',
    sameAsEnglishIn: {
        'filterBar.status': ['de', 'id', 'nl', 'pl'],
        'card.window.total': ['es', 'fr', 'id'],
    },
    leafCount: 37,
});

describeAreaStrings({
    name: 'New Goal form',
    root: 'dashboard.goalNew',
    sameAsEnglishIn: {
        'fields.description': ['fr'],
        'windows.total': ['es', 'fr', 'id'],
        'work.label': [
            'de',
            'es',
            'fr',
            'he',
            'hi',
            'id',
            'it',
            'ja',
            'ko',
            'nl',
            'pl',
            'pt',
            'ru',
            'th',
            'tr',
            'uk',
            'vi',
            'zh',
        ],
    },
    leafCount: 53,
});

describeAreaStrings({
    name: 'Goal page',
    root: 'dashboard.goalDetail',
    sameAsEnglishIn: {
        'sections.details': ['de', 'nl'],
        'progress.target': ['id'],
        'window.total': ['es', 'fr', 'id'],
        'details.minutes': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'pt'],
        'details.deadline': ['nl'],
        'details.plugin': ['it', 'nl'],
        'tabs.sessions': ['fr'],
        'tabs.orchestrator': ['de', 'nl'],
        'loop.iteration': ['de'],
        'limits.executionTargets.cloud': ['de', 'fr', 'id', 'it', 'nl'],
        'orchestrator.kinds.limit': ['de', 'pl'],
        'sessions.columns.iteration': ['de'],
        'work.title': [
            'de',
            'es',
            'fr',
            'he',
            'hi',
            'id',
            'it',
            'ja',
            'ko',
            'nl',
            'pl',
            'pt',
            'ru',
            'th',
            'tr',
            'uk',
            'vi',
            'zh',
        ],
    },
    leafCount: 199,
});

/** A Goal without a limit shows "No limit" in place of the amount: "Spent $3.20 of No limit". */
it.each(['en', 'ko', 'th', 'vi'])('reads right for a Goal without a limit in %s', (locale) => {
    expect(rawText(locale, 'dashboard.goalDetail.loop.spent')).toContain('{spent} / {cap}');
});
