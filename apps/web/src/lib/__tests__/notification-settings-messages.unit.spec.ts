import { describeAreaStrings } from './area-strings';

/**
 * The notification preferences (the event and channel table, quiet hours, resetting, errors) were in English
 * on translated pages.
 */
describeAreaStrings({
    name: 'Notification settings',
    root: 'notifications-v2.preferences',
    sameInEveryLocale: ['switchLabel'],
    sameAsEnglishIn: {
        'columns.email': ['id', 'it', 'vi'],
    },
    notRendered: [
        'subtitle',
        'empty',
        'quietHours.title',
        'quietHours.timezone',
        'mute.title',
        'mute.until',
    ],
});
