import {
    PUBLIC_STATS_MAX_OWN_ORGANIZATIONS,
    isPublicStatsEnabled,
    readPublicStatsConfig,
} from './public-stats.config';

const ORG_A = '0b7e7c1e-6f6a-4c55-9a4c-1f2b3c4d5e6f';
const ORG_B = '9d3f2a10-1b2c-4d3e-8f4a-5b6c7d8e9f00';

describe('public statistics — configuration', () => {
    describe('EVER_PUBLIC_STATS_ENABLED', () => {
        it.each([
            [undefined, false],
            ['', false],
            ['true', true],
            [' true ', true],
            ['false', false],
            ['TRUE', false],
            ['True', false],
            ['1', false],
            ['yes', false],
            ['on', false],
            ['0', false],
        ])('EVER_PUBLIC_STATS_ENABLED=%s ⇒ enabled: %s', (value, enabled) => {
            const env: Record<string, string | undefined> = {};
            if (value !== undefined) env.EVER_PUBLIC_STATS_ENABLED = value;
            expect(isPublicStatsEnabled(env)).toBe(enabled);
            expect(readPublicStatsConfig(env).enabled).toBe(enabled);
        });

        it('is off, with no own Organization and no warning, on an empty environment', () => {
            expect(readPublicStatsConfig({})).toEqual({
                enabled: false,
                ownOrganizationIds: [],
                warnings: [],
            });
        });

        it('reports a value that is neither true nor false, and keeps the route off', () => {
            expect(readPublicStatsConfig({ EVER_PUBLIC_STATS_ENABLED: 'yes' })).toEqual({
                enabled: false,
                ownOrganizationIds: [],
                warnings: ['EVER_PUBLIC_STATS_ENABLED:unrecognised_value_treated_as_off'],
            });
        });
    });

    describe('EVER_PUBLIC_STATS_OWN_ORGANIZATION_IDS', () => {
        const read = (value: string) =>
            readPublicStatsConfig({ EVER_PUBLIC_STATS_OWN_ORGANIZATION_IDS: value });

        it('reads a comma-separated list, trimmed and lower-cased', () => {
            expect(read(` ${ORG_A} , ${ORG_B.toUpperCase()} `)).toMatchObject({
                ownOrganizationIds: [ORG_A, ORG_B],
                warnings: [],
            });
        });

        it.each(['', '   ', ',', ' , ,, '])('reads %j as no Organization at all', (value) => {
            expect(read(value)).toMatchObject({ ownOrganizationIds: [], warnings: [] });
        });

        it('keeps one of each id', () => {
            expect(read(`${ORG_A},${ORG_B},${ORG_A.toUpperCase()}`).ownOrganizationIds).toEqual([
                ORG_A,
                ORG_B,
            ]);
        });

        it('drops an id that is not a UUID and says so without repeating it', () => {
            const config = read(`${ORG_A},acme-inc,${ORG_B},' OR 1=1 --`);
            expect(config.ownOrganizationIds).toEqual([ORG_A, ORG_B]);
            expect(config.warnings).toEqual([
                'EVER_PUBLIC_STATS_OWN_ORGANIZATION_IDS:malformed_id_ignored',
            ]);
            expect(JSON.stringify(config.warnings)).not.toContain('acme-inc');
        });

        it('reads a list of only malformed ids as no Organization', () => {
            expect(read('acme-inc,12345').ownOrganizationIds).toEqual([]);
        });

        it(`keeps at most ${PUBLIC_STATS_MAX_OWN_ORGANIZATIONS} Organizations`, () => {
            const ids = Array.from(
                { length: PUBLIC_STATS_MAX_OWN_ORGANIZATIONS + 3 },
                (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
            );
            const config = read(ids.join(','));
            expect(config.ownOrganizationIds).toEqual(
                ids.slice(0, PUBLIC_STATS_MAX_OWN_ORGANIZATIONS),
            );
            expect(config.warnings).toEqual([
                'EVER_PUBLIC_STATS_OWN_ORGANIZATION_IDS:over_limit_ignored',
            ]);
        });

        it('does not switch the route on by itself', () => {
            expect(read(ORG_A).enabled).toBe(false);
        });
    });
});
