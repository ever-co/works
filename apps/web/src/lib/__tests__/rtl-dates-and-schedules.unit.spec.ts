import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE = join(__dirname, '..', '..');

function read(file: string): string {
    return readFileSync(join(SOURCE, file), 'utf8');
}

/**
 * "2026-10-27" after an Arabic word reads "27-10-2026", and the stars of a
 * schedule change places: a value like that is isolated inside its sentence.
 */
const VALUES_IN_A_SENTENCE = [
    ['components/settings/FleetCostCeiling.tsx', 'day: isolateLeftToRight('],
    ['components/settings/UsageCreditsSettings.tsx', 'period: isolateLeftToRight('],
    ['components/fleet/cloud/CloudUsageBlock.tsx', 'date: isolateLeftToRight('],
    ['components/fleet/cloud/CloudComputerActions.tsx', 'date: isolateLeftToRight('],
    ['components/dashboard/AgentsPreviewSection.tsx', 'cadence: isolateLeftToRight('],
];

/** What a person or an Agent wrote starts where its own language starts. */
const TEXTS_SOMEBODY_WROTE = [
    'components/agents/MessageDetail.tsx',
    'components/ai/ChatToolResult.tsx',
    'components/ai/canvas/components.tsx',
    'components/approvals/ApprovalsQueue.tsx',
    'components/catalog/WorkflowRunTrace.tsx',
    'components/common/composer/AttachmentPreview.tsx',
    'components/goals/GoalResultsPanel.tsx',
    'components/markdown/MarkdownContent.tsx',
    'components/meetings/MeetingDetailClient.tsx',
    'components/memory/MemoryFilePreview.tsx',
];

describe('dates and schedules on a right-to-left page', () => {
    it.each(VALUES_IN_A_SENTENCE)('%s isolates the value', (file, isolated) => {
        expect(read(file)).toContain(isolated);
    });

    it('a command, an address, a schedule or a block of data reads from the left', () => {
        const rule =
            /code,\s*kbd,\s*pre:not\(\[dir\]\) \{\s*direction: ltr;\s*unicode-bidi: isolate;\s*\}/;

        expect(read('app/[locale]/globals.css')).toMatch(rule);
    });

    it.each(TEXTS_SOMEBODY_WROTE)('%s lets the text choose its side', (file) => {
        expect(read(file)).toMatch(/<pre\s+dir="auto"/);
    });
});
