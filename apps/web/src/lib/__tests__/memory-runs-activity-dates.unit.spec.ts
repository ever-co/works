import { describePageLanguageDates } from './page-language-dates';

describePageLanguageDates('Memory, Runs, Activity and the computer page', [
    'app/[locale]/(dashboard)/activity',
    'components/memory',
    'components/runs',
    'components/activity-log',
    'components/computer',
]);
