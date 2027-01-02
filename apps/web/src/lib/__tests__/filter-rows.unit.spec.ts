import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Between a phone and a wide desktop the filters of a list stand in one row. With the chat open
 * the row was wider than the page: Reset left it, and Status lay on the search field.
 */
const SOURCE = join(__dirname, '../..');
const TASKS = 'app/[locale]/(dashboard)/tasks/page.tsx';
const IDEAS = 'components/ideas/IdeasPageClient.tsx';
const MISSIONS = 'components/missions/MissionsList.tsx';
const MEETINGS = 'components/meetings/MeetingsList.tsx';

function read(file: string): string {
    return readFileSync(join(SOURCE, file), 'utf8');
}

describe('the filters of a list on a narrow page', () => {
    it.each([TASKS, IDEAS, MISSIONS, MEETINGS])('go to a second line in %s', (file) => {
        const row = read(file).match(/className="([^"]*@lg\/main:flex-row[^"]*)"/)?.[1];

        expect(row).toContain('@lg/main:flex-wrap');
    });

    it.each([TASKS, IDEAS, MISSIONS])('leave the search field its width in %s', (file) => {
        const label = read(file).match(/<label className="([^"]*flex-1[^"]*)"/)?.[1];

        expect(label).toContain('@lg/main:min-w-32');
    });

    it.each([TASKS, IDEAS, MISSIONS, MEETINGS])('have controls of one height in %s', (file) => {
        const source = read(file);
        const start = source.indexOf('@lg/main:flex-row');
        const row = source.slice(start, source.indexOf('</form>', start));

        // The selects (`xs`) and the buttons (`sm`) are h-8; a higher field lifts its label.
        expect(row).toContain('size="sm"');
        expect(row).not.toMatch(/[" ]h-(9|1\d)[" ]/);
    });
});
