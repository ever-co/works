import { describe, expect, it } from 'vitest';
import { readWorkKindFilter, withWorkKindFilter, workKindFilterChoices } from './kind-filter';

describe('the type in the address of the Works page', () => {
    it.each([
        ['project', 'project'],
        [' Website ', 'website'],
        ['spaceship', null],
        ['', null],
        [undefined, null],
        [['blog', 'website'], null],
    ])('reads %j as %j', (value, kind) => {
        expect(readWorkKindFilter(value)).toBe(kind);
    });

    it('changes the type and leaves the rest of the address alone', () => {
        const address = 'https://app.example.com/fr/works?view=board';

        const filtered = withWorkKindFilter(address, 'blog');

        expect(filtered).toBe('https://app.example.com/fr/works?view=board&kind=blog');
        expect(withWorkKindFilter(filtered, null)).toBe(address);
    });
});

describe('the types the filter offers', () => {
    const EVERYTHING_ON = { disabledKinds: [], projectWorksEnabled: true, selected: null };

    it('offers Projects only where the installation creates them', () => {
        const off = { ...EVERYTHING_ON, projectWorksEnabled: false };

        expect(workKindFilterChoices(EVERYTHING_ON)).toContain('project');
        expect(workKindFilterChoices(off)).not.toContain('project');
    });

    it('leaves out Apps while they are switched off', () => {
        const withoutApps = { ...EVERYTHING_ON, disabledKinds: ['app'] };

        expect(workKindFilterChoices(EVERYTHING_ON)).toContain('app');
        expect(workKindFilterChoices(withoutApps)).not.toContain('app');
    });

    it('keeps the type the address already asks for', () => {
        const opened = {
            disabledKinds: ['app'],
            projectWorksEnabled: false,
            selected: 'project' as const,
        };

        expect(workKindFilterChoices(opened)).toContain('project');
    });
});
