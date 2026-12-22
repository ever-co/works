import { describeAreaStrings } from './area-strings';

/**
 * The live view of an Agent's computer (`dashboard.computer`): the stage and its states, the computer
 * picker, taking and giving back control, the browser profile and the keyboard shortcuts. The whole
 * group was missing from every translated bundle, so the view showed in English.
 */
describeAreaStrings({
    name: 'Computer view',
    root: 'dashboard.computer',
    leafCount: 193,
    sameInEveryLocale: ['banner', 'notAttended.command'],
    sameAsEnglishIn: {
        briefLabel: ['pl'],
        briefMission: ['de'],
        channelTerminal: ['de', 'es', 'fr', 'id', 'nl', 'pl', 'pt', 'tr'],
        liveBadge: ['de', 'nl'],
        'nodePicker.capabilitiesTerminal': ['de', 'es', 'fr', 'id', 'nl', 'pl', 'pt', 'tr'],
        'nodePicker.reasonOffline': ['de', 'it', 'nl'],
        'offline.title': ['nl'],
        'profile.signedInCount': ['fr', 'nl', 'pt'],
        'shortcuts.title': ['id'],
    },
    notRendered: [
        'tabLabel',
        'a11y.modeChanged',
        'a11y.modeWatchingName',
        'a11y.modeControllingName',
        'control.deniedByPolicy',
        'control.extended',
    ],
});
