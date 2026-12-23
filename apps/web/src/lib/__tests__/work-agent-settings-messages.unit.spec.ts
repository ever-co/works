import { describeAreaStrings } from './area-strings';

/**
 * The Work Agent settings page (`dashboard.settings.workAgent`) was partly English in every translated
 * locale: its sections, fields, actions, the build queue, the metrics, the run labels and the toasts.
 */
describeAreaStrings({
    name: 'Work Agent settings',
    root: 'dashboard.settings.workAgent',
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'metrics.items': ['nl'],
        'metrics.works': ['hi', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'ru', 'th', 'uk', 'vi', 'zh'],
        'sections.guardrails.title': ['de'],
    },
    leafCount: 71,
});
