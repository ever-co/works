import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const FLEET = join(__dirname, '..', '..', 'components', 'fleet');

/**
 * The browser runs a time bar from right to left on an Arabic or Hebrew page,
 * so a mark placed from the left stands at the wrong moment of the recording.
 */
it.each(['sessions/SessionReplayPlayer.tsx', 'desktop/DesktopRecordings.tsx'])(
    'places the marks of %s from the start of the time bar',
    (file) => {
        const source = readFileSync(join(FLEET, file), 'utf8');

        expect(source).toMatch(/insetInlineStart: `\$\{[^`]*%`/);
        expect(source).not.toMatch(/\b(?:left|right): `[^`]*%`/);
    },
);
