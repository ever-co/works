import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const FOLDER = join(process.cwd(), 'src', 'components', 'onboarding');

/** Classes that name the left or the right side; Arabic and Hebrew need the start or the end. */
const SIDE_CLASS =
    /(?<=[\s'"`:])(?:text-left|text-right|border-[lr]|(?:ml|mr|pl|pr)-[\d.]+)(?=[\s'"`])/g;

/** An arrow that points along the reading direction and is not turned round for the other one. */
const UNTURNED_ARROW = /<Arrow(?:Left|Right)\b(?![^>]*rtl:rotate-180)[^>]*>/g;

const components = readdirSync(FOLDER, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.tsx') && !file.includes('.spec.'),
);

describe('the setup wizard in a language that is read from the right', () => {
    it.each(components)('%s follows the reading direction', (file) => {
        const source = readFileSync(join(FOLDER, file), 'utf8');

        expect(source.match(SIDE_CLASS)).toBeNull();
        expect(source.match(UNTURNED_ARROW)).toBeNull();
    });
});
