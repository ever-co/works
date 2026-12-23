import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const COMPONENTS = join(__dirname, '..', '..', 'components');

/** Menus that open beside their button. On an Arabic page that button is on the other side. */
const MENUS = [
    'ai/ChatModelSelector.tsx',
    'ai/ChatProviderSelector.tsx',
    'computer/ComputerControls.tsx',
    'computer/ComputerNodePicker.tsx',
    'kb/workbench/KbDocumentContextMenu.tsx',
    'knowledge/LibraryDocumentRow.tsx',
    'knowledge/LibraryFolderRail.tsx',
    'settings/notifications/MatrixOverflowPicker.tsx',
    'skills/SkillTagFilter.tsx',
    'tasks/RunWithAgentMenu.tsx',
    'tasks/TasksKanbanView.tsx',
    'works/detail/kb/KbCitationHover.tsx',
];

const FIXED_SIDE = /absolute[^'"`]*\s(left|right)-(0|full)(?=[\s'"`])/;

it.each(MENUS)('%s opens its menu on the reading side', (file) => {
    const source = readFileSync(join(COMPONENTS, file), 'utf8');

    expect(source).toMatch(/\b(start|end)-(0|full)\b/);
    expect(source).not.toMatch(FIXED_SIDE);
});
