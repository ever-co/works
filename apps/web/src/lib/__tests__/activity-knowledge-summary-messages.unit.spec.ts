import { describeAreaStrings } from './area-strings';

/**
 * The Activity page showed the English summary the API stores for a moved, edited, archived or
 * deleted knowledge document in every language. `knowledge` names the document and says what
 * happened to it.
 */
describeAreaStrings({
    name: 'Activity knowledge document rows',
    root: 'dashboard.activity.summary',
    groups: ['knowledge'],
    leafCount: 10,
    numericValues: { count: 3 },
    requirePluralForms: true,
});
