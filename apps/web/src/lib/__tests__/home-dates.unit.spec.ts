import { describePageLanguageDates } from './page-language-dates';

describePageLanguageDates('Goals, Meetings, the notifications and the account pages', [
    'app/[locale]/(auth)',
    'components/budgets',
    'components/common',
    'components/dashboard/NotificationDropdown.tsx',
    'components/goals',
    'components/meetings',
    'components/missions',
]);
