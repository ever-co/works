import { checkTranslatedStrings } from './translated-strings-check';

/**
 * The notification preferences (the event and channel table, quiet hours, resetting, errors) were in English
 * on translated pages. No component reads the unused groups.
 */
checkTranslatedStrings({
    name: 'notification settings strings',
    roots: ['notifications-v2'],
    unused: [
        'notifications-v2.channels',
        'notifications-v2.inbox',
        'notifications-v2.detail',
        'notifications-v2.composer',
        'notifications-v2.preferences.subtitle',
        'notifications-v2.preferences.empty',
        'notifications-v2.preferences.quietHours.title',
        'notifications-v2.preferences.quietHours.timezone',
        'notifications-v2.preferences.mute.title',
        'notifications-v2.preferences.mute.until',
    ],
    minimumLeaves: 119,
    sameInEveryLocale: ['notifications-v2.preferences.switchLabel'],
    sameAsEnglishIn: {
        'notifications-v2.emails.wizard.addressPlaceholder': [
            'ar',
            'bg',
            'he',
            'hi',
            'ja',
            'ko',
            'ru',
            'th',
            'uk',
            'zh',
        ],
        'notifications-v2.emails.wizard.later': ['nl'],
        'notifications-v2.preferences.columns.email': ['id', 'it', 'vi'],
    },
});
