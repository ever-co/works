import { describeAreaStrings } from './area-strings';

/** The names of the Activity tabs, their shortcut hint and the heading of the log were in English. */
describeAreaStrings({
    name: 'Activity tabs',
    root: 'dashboard.activity',
    groups: ['viewToggle', 'shortcuts', 'logHeading'],
    sameAsEnglishIn: {
        'viewToggle.sessions': ['fr'],
        'viewToggle.log': ['id'],
        'viewToggle.runs': ['nl'],
    },
});
