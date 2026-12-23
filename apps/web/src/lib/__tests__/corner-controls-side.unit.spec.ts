import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const COMPONENTS = join(__dirname, '..', '..', 'components');

/**
 * Pages with a control, a status or an icon in the corner of a card or a row.
 * In Arabic and Hebrew the text of the card starts on the right, so a control
 * with a fixed right side stands on that text.
 */
const FILES = [
    'activity-log/ActivityTable.tsx',
    'agents/AgentActivityClient.tsx',
    'dashboard/DashboardSidebar.tsx',
    'dashboard/HeaderCountBadge.tsx',
    'dashboard/NotificationDropdown.tsx',
    'dashboard/RunnerStatusPill.tsx',
    'dashboard/sidebar-open.ts',
    'footer/LanguageSelector.tsx',
    'ideas/IdeaCard.tsx',
    'ideas/IdeaDetailClient.tsx',
    'inbox/InboxClient.tsx',
    'missions/MissionCard.tsx',
    'settings/PipelineDefaultSelector.tsx',
    'settings/notifications/MatrixGroup.tsx',
    'settings/notifications/MatrixOverflowPicker.tsx',
    'settings/notifications/QuietHoursRow.tsx',
    '../app/[locale]/(dashboard)/settings/settings-layout-client.tsx',
    '../lib/utils/notification-styles.ts',
    'tasks/TasksList.tsx',
    'works/WorkErrorPopup.tsx',
    'works/detail/WorkAgentsDropdown.tsx',
    'works/detail/kb/KbTreeDocRow.tsx',
    'works/detail/overview/WorkStats.tsx',
];

/** `left-2`, `mr-auto` or `text-left` keep their side in Arabic and Hebrew. `left-1/2` centres. */
const FIXED_SIDE =
    /(?:^|[\s'"`:])-?(?:(?:left|right|m[lr]|p[lr])-(?!1\/2)(?:\d|auto|full|\[)|text-(?:left|right)\b|border-[lr]\b)[^\s'"`]*/g;

it.each(FILES)('%s places everything by the reading direction', (file) => {
    const source = readFileSync(join(COMPONENTS, file), 'utf8');

    expect(source.match(FIXED_SIDE) ?? []).toEqual([]);
});
