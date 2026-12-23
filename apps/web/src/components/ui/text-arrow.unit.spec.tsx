import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TextArrow } from './text-arrow';

// Vitest's root is `apps/web` (see vitest.config.ts).
const SOURCE_DIR = resolve(process.cwd(), 'src');
/** An arrow beside a text of the page: `← {t('back')}`, `{t('more')} →`, or at the start of a line. */
const BARE_ARROW =
    /&[lr]arr;|[→←] \{t|\{t\([^\n]*\)\}(?:\{' '\}\s+| )[→←]|^\s*[→←](?:\s|$)|>[→←]</m;

function componentFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
            return componentFiles(path);
        }
        const isComponent = path.endsWith('.tsx') && !path.includes('.spec.');
        if (!isComponent) {
            return [];
        }
        return [path];
    });
}

describe('TextArrow', () => {
    it('points forward or back, and turns around on a right-to-left page', () => {
        const { container } = render(
            <>
                <TextArrow />
                <TextArrow to="back" />
            </>,
        );
        const arrows = [...container.children];

        expect(arrows.map((arrow) => arrow.textContent)).toEqual(['→', '←']);
        for (const arrow of arrows) {
            expect(arrow.className).toContain('rtl:-scale-x-100');
        }
    });

    it('draws every arrow beside a text of the page', () => {
        // The Fleet pages turn their arrows themselves.
        const bare = componentFiles(SOURCE_DIR)
            .map((file) => relative(SOURCE_DIR, file).split(sep).join('/'))
            .filter((file) => !file.startsWith('components/fleet/'))
            .filter((file) => BARE_ARROW.test(readFileSync(join(SOURCE_DIR, file), 'utf8')));

        expect(bare).toEqual([]);
    });
});
