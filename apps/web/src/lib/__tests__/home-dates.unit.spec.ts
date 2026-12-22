import { describePageLanguageDates } from './page-language-dates';

describePageLanguageDates('Goals, Meetings, the notifications and the account pages', [
    'app/[locale]/(auth)',
    'components/budgets',
    'components/common',
    'components/dashboard/NotificationDropdown.tsx',
    'components/goals/GoalCard.tsx',
    'components/goals/GoalDetailClient.tsx',
    'components/goals/GoalOrchestratorLog.tsx',
    'components/goals/GoalResultsPanel.tsx',
    'components/goals/GoalSessionsPanel.tsx',
    'components/meetings',
]);
