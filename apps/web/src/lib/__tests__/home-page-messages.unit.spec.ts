import { describeAreaStrings } from './area-strings';

/**
 * The Home screen (`dashboard.home`): what waits for the user, today's counters, the agents at work, the
 * spending of the week and the recent activity were in English on translated pages.
 */
describeAreaStrings({
    name: 'Home',
    root: 'dashboard.home',
    sameInEveryLocale: ['thisWeek.noAverage'],
    sameAsEnglishIn: {
        'needsYou.kinds.question': ['fr'],
    },
    notRendered: [
        'greeting.morning',
        'greeting.afternoon',
        'greeting.evening',
        'score.label',
        'score.needsYou',
        'score.workingNow',
        'score.doneToday',
        'score.failedToday',
        'timezoneFootnote',
        'composer.placeholder',
        'composer.hint',
        'composer.sending',
        'composer.counter',
        'composer.created',
        'composer.open',
        'composer.failed',
        'composer.retry',
        'composer.throttled',
        'composer.noRuntime',
        'composer.configure',
        'composer.dismiss',
        'glance.title',
        'glance.overflow',
    ],
});
