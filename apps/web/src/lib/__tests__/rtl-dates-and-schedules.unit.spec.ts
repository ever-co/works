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

describe('dates and schedules on a right-to-left page', () => {
    it.each(VALUES_IN_A_SENTENCE)('%s isolates the value', (file, isolated) => {
        expect(read(file)).toContain(isolated);
    });

    it('a command, an address or a schedule in <code> and <kbd> reads from the left', () => {
        const rule = /code,\s*kbd \{\s*direction: ltr;\s*unicode-bidi: isolate;\s*\}/;

        expect(read('app/[locale]/globals.css')).toMatch(rule);
    });
});
