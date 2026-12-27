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

/** The page of the notification channels was written in English in the code, for every language. */
describeAreaStrings({
    name: 'Notification channels',
    root: 'notifications-v2.channels',
    sameAsEnglishIn: {
        'columns.name': ['de'],
        'columns.provider': ['it', 'nl'],
        'fields.webhookUrl': ['ja', 'zh'],
    },
    notRendered: ['actions.edit', 'actions.disable', 'testResult.delivered'],
    leafCount: 35,
});
