import { describeAreaStrings } from './area-strings';

/**
 * The Schedules page (`dashboard.schedules`): the list with its filters and countdowns, the menu of a
 * schedule, the health review and the reasons a schedule cannot run or be paused. Most of these texts
 * were missing from every translated bundle, so the page mixed two languages.
 */
describeAreaStrings({
    name: 'Schedules page',
    root: 'dashboard.schedules',
    sameAsEnglishIn: {
        'cadence.manual': ['es', 'id', 'pt'],
        'columns.agent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'columns.cadence': ['fr'],
        'columns.status': ['de', 'id', 'nl', 'pl', 'pt'],
        'countdown.days': ['pt'],
        'countdown.in': ['de'],
        'countdown.seconds': ['pt'],
        'filters.agent': ['de', 'fr', 'nl', 'pl', 'vi'],
        'filters.healthOk': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pt'],
        'filters.status': ['de', 'id', 'nl', 'pl', 'pt'],
        'health.ok': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pt'],
        'sourceTypes.nodeSchedule': ['de', 'it', 'nl'],
        'statuses.active': ['fr'],
        'statuses.error': ['es'],
        'calendar.week': ['nl'],
        'calendar.chipName': [
            'bg',
            'de',
            'es',
            'fr',
            'he',
            'hi',
            'id',
            'it',
            'ko',
            'nl',
            'pl',
            'pt',
            'ru',
            'th',
            'tr',
            'uk',
            'vi',
        ],
    },
    notRendered: [
        'filters.source',
        'filters.anySource',
        'openWorkspace',
        'backToActivity',
        'pausedSince',
        'health.checkedAt',
        'runNow.openRun',
    ],
    numericValues: { count: 3, total: 3 },
});
