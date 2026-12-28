import { digest } from './bindings';
import { candidate } from './evidence';
import { withSummaries } from './knowledge';
import { publicPrefix } from './public-text';

const globe = '🌐';
const limits = [
    { remaining: 2, kept: globe },
    { remaining: 1, kept: '' },
    { remaining: 0, kept: '' },
];

describe('Public text boundaries', () => {
    it('retains the low surrogate at the last unit of a complete pair', () => {
        const text = 'x'.repeat(158) + globe;
        expect(publicPrefix(text + 'tail', 160)).toBe(text);
        expect(publicPrefix(text, 160).charCodeAt(159)).toBe(globe.charCodeAt(1));
    });

    it.each(['\ud800', '\udfff'])(
        'refuses lone units in a listing before clipping (%j)',
        (unit) => {
            // A Node UTF-8 round trip replaces a lone surrogate with U+FFFD.
            expect(Buffer.from(unit).toString('utf8')).toBe('\ufffd');
            const item = { slug: 'clock', name: 'Clock', description: 'Public' };
            for (const invalid of [
                { ...item, name: 'x'.repeat(159) + unit },
                { ...item, description: 'x'.repeat(1199) + unit },
                { ...item, name: 'x'.repeat(160) + unit },
                { ...item, description: 'before' + unit + 'after' },
            ]) {
                expect(candidate('work', [invalid])).toEqual(candidate('work', []));
            }
        },
    );

    it.each(limits)(
        'projects the signed listing with $remaining units left',
        ({ remaining, kept }) => {
            const name = 'x'.repeat(160 - remaining);
            const description = 'y'.repeat(1200 - remaining);
            const item = { slug: 'clock', name: name + globe, description: description + globe };
            const release = candidate('work', [item]);
            const sources = [
                { slug: item.slug, title: name + kept, description: description + kept },
            ];

            expect(release.sources).toEqual(sources);
            expect(release.digest).toBe(digest(['work', sources]));
        },
    );

    it.each(limits)(
        'joins both public fields with $remaining units left',
        ({ remaining, kept }) => {
            const base = 'y'.repeat(600 - remaining);
            const extra = 'z'.repeat(600 - remaining);
            const item = { slug: 'clock', title: 'Clock', description: base + globe };
            // The signed KB proof retains the historical 600-unit prefix.
            const summary = Object.freeze({
                slug: item.slug,
                version: 1,
                text: (extra + globe).slice(0, 600),
            });
            const [projected] = withSummaries([item], [summary]);

            expect(projected.description).toBe(base + kept + ' · ' + extra + kept);
            expect(Buffer.from(projected.description).toString('utf8')).toBe(projected.description);
        },
    );

    it.each(['\ud800', '\udfff'])(
        'withholds a malformed direct projection without changing a signed summary (%j)',
        (unit) => {
            const item = { slug: 'clock', title: 'Clock', description: 'x'.repeat(599) + unit };
            const summary = Object.freeze({ slug: item.slug, version: 1, text: 'Current' });

            expect(withSummaries([item], [])).toEqual([]);
            expect(withSummaries([item], [summary])).toEqual([]);

            const valid = { ...item, description: 'Public' };
            const badTitle = { ...valid, title: 'Before' + unit + 'After' };
            expect(withSummaries([badTitle], [summary])).toEqual([]);
            const malformed = { ...summary, text: 'Before' + unit + 'After' };
            expect(withSummaries([valid], [malformed])).toEqual([]);
            const correction = { ...summary, correctedAt: 1, text: item.description };
            expect(withSummaries([valid], [correction])).toEqual([]);
            expect(withSummaries([valid], [{ ...correction, text: 'x'.repeat(601) }])).toEqual([]);
            expect(summary.text).toBe('Current');
        },
    );

    it('preserves a complete correction without including the previous description', () => {
        const item = { slug: 'clock', title: 'Clock', description: 'Superseded' };
        const text = 'x'.repeat(598) + globe;
        const correction = { slug: item.slug, version: 2, correctedAt: 1, text };

        expect(withSummaries([item], [correction])).toEqual([{ ...item, description: text }]);
    });
});
