import { describe, expect, it } from 'vitest';
import { englishTexts } from '@/lib/__tests__/english-texts';
import { landingTypeToWorkKind, readPromptHandoff, withoutLinkLines } from './prompt-handoff';

const BASE = 'https://app.ever.works/onboarding';

describe('withoutLinkLines: what a Work is named after', () => {
    it.each([
        ['Seed swaps\nhttps://github.com/example/seeds', 'Seed swaps'],
        ['Seed swaps\nin Ireland', 'Seed swaps\nin Ireland'],
        ['Copy https://example.com today', 'Copy https://example.com today'],
        ['https://example.com', 'https://example.com'],
    ])('names %j after %j', (prompt, expected) => {
        expect(withoutLinkLines(prompt)).toBe(expected);
    });
});

describe('readPromptHandoff — the ever.works home-page hand-off', () => {
    it('reads the prompt and the chosen type, and removes them and the funnel id from the hash', () => {
        const handoff = readPromptHandoff(
            `${BASE}#prompt=AI%20robots%20directory&corrId=abcdef12-3456&type=directory-website`,
        );

        // The wizard reads `corrId` itself when it mounts; here it is only removed.
        expect(handoff).toEqual({
            prompt: 'AI robots directory',
            kind: 'directory',
            cleanedHref: BASE,
        });
    });

    it('removes only what it consumed, so other hand-off keys survive', () => {
        const handoff = readPromptHandoff(`${BASE}#prompt=Blog&type=blog&campaign=u1,u2`);

        expect(handoff?.cleanedHref).toBe(`${BASE}#campaign=u1%2Cu2`);
    });

    it('puts the repositories the visitor added below the prompt, each once', () => {
        const repos = ['https://github.com/example/one', 'https://github.com/example/two'];
        const hash = new URLSearchParams({
            prompt: 'Compare these with https://github.com/example/two',
            repos: repos.map(encodeURIComponent).join(','),
        });

        const handoff = readPromptHandoff(`${BASE}#${hash}`);

        expect(handoff?.prompt).toBe(
            'Compare these with https://github.com/example/two\nhttps://github.com/example/one',
        );
        expect(handoff?.cleanedHref).toBe(BASE);
    });

    it.each(['javascript%3Aalert(1)', 'http%3A%2F%2Fexample.com', 'not-a-link', '%E0%A4%A', ''])(
        'leaves out what is no https link: "%s"',
        (repos) => {
            const hash = new URLSearchParams({ prompt: 'Blog', repos });

            expect(readPromptHandoff(`${BASE}#${hash}`)?.prompt).toBe('Blog');
        },
    );

    it('leaves out a repository that no longer fits, instead of cutting its link', () => {
        const prompt = 'a'.repeat(4990);
        const hash = new URLSearchParams({ prompt, repos: 'https://github.com/example/one' });

        const handoff = readPromptHandoff(`${BASE}#${hash}`);

        expect(handoff?.prompt).toBe(prompt);
        expect(handoff?.shortened).toBeUndefined();
    });

    it('says that attached files stayed behind, and removes them from the address', () => {
        const handoff = readPromptHandoff(`${BASE}#prompt=Blog&attachments=u1%2Cu2`);

        expect(handoff?.filesLeft).toBe(true);
        expect(handoff?.cleanedHref).toBe(BASE);
        expect(readPromptHandoff(`${BASE}#prompt=Blog&attachments=`)?.filesLeft).toBeUndefined();
    });

    it('brings the files along when the home page sends their note', () => {
        const files = 'eyJ2IjoxfQ.c2lnbmF0dXJl';
        const handoff = readPromptHandoff(`${BASE}#prompt=Blog&attachments=u1&files=${files}`);

        expect(handoff?.filesNote).toBe(files);
        expect(handoff?.filesLeft).toBeUndefined();
        expect(handoff?.cleanedHref).toBe(BASE);
    });

    it.each(['no-signature', 'two.dots.here', 'sp ace.x', '.', `${'a'.repeat(8000)}.b`])(
        'says that the files stayed behind when their note is unusable: %.20s',
        (files) => {
            const hash = new URLSearchParams({ prompt: 'Blog', attachments: 'u1', files });
            const handoff = readPromptHandoff(`${BASE}#${hash}`);

            expect(handoff?.filesNote).toBeUndefined();
            expect(handoff?.filesLeft).toBe(true);
        },
    );

    it('names the files that stayed behind, next to a note or without one', () => {
        const left = 'left=big%20film.mov&left=a%00b.pdf&left=';
        const withNote = readPromptHandoff(`${BASE}#prompt=x&files=body.mac&${left}`);
        const without = readPromptHandoff(`${BASE}#prompt=x&attachments=u1&${left}`);

        expect(withNote).toMatchObject({ filesNote: 'body.mac', cleanedHref: BASE });
        expect(withNote?.leftFiles).toEqual(['big film.mov', 'ab.pdf']);
        expect(without?.leftFiles).toEqual(['big film.mov', 'ab.pdf']);
        expect(without?.filesLeft).toBeUndefined();
    });

    it('reads no more names than the line under the prompt can hold', () => {
        const left = Array.from({ length: 30 }, () => `left=${'n'.repeat(300)}`).join('&');
        const names = readPromptHandoff(`${BASE}#prompt=x&${left}`)?.leftFiles ?? [];

        expect(names).toHaveLength(11);
        expect(names[0]).toHaveLength(100);
    });

    it('strips the type too, so the URL no longer reads #type=directory-website', () => {
        const handoff = readPromptHandoff(`${BASE}#prompt=x&type=directory-website`);

        expect(handoff?.cleanedHref).toBe(BASE);
    });

    it('accepts the legacy ?prompt= query form', () => {
        const handoff = readPromptHandoff(`${BASE}?prompt=Landing%20page%20for%20my%20cafe&utm=x`);

        expect(handoff?.prompt).toBe('Landing page for my cafe');
        expect(handoff?.cleanedHref).toBe(`${BASE}?utm=x`);
    });

    it('sanitises and bounds the prompt', () => {
        const long = 'a'.repeat(6000);
        const handoff = readPromptHandoff(
            `${BASE}#prompt=${encodeURIComponent(`hi\u0007 ${long}`)}`,
        );

        expect(handoff?.prompt.startsWith('hi ')).toBe(true);
        expect(handoff?.prompt).not.toContain('\u0007');
        expect(handoff?.prompt.length).toBeLessThanOrEqual(5000);
        expect(handoff?.shortened).toBe(true);
        expect(readPromptHandoff(`${BASE}#prompt=${'a'.repeat(5000)}`)?.shortened).toBeUndefined();
    });

    it('answers null when there is no prompt', () => {
        expect(readPromptHandoff(BASE)).toBeNull();
        expect(readPromptHandoff(`${BASE}#type=blog`)).toBeNull();
        expect(readPromptHandoff(`${BASE}#prompt=%20%20`)).toBeNull();
    });

    it('only reads the hand-off on the onboarding page', () => {
        // `/tasks/new?prompt=…` and `/agents/new?prompt=…` own their `prompt`;
        // the dashboard's auto-opened wizard must not take it.
        expect(readPromptHandoff('https://app.ever.works/tasks/new?prompt=Fix%20login')).toBeNull();
        expect(readPromptHandoff('https://app.ever.works/agents/new#prompt=x')).toBeNull();
        expect(readPromptHandoff('https://app.ever.works/onboarding-help#prompt=x')).toBeNull();
        expect(readPromptHandoff('https://app.ever.works/en/onboarding#prompt=x')?.prompt).toBe(
            'x',
        );
        expect(readPromptHandoff('https://app.ever.works/onboarding/#prompt=x')?.prompt).toBe('x');
    });

    it('answers null for a URL it cannot parse', () => {
        expect(readPromptHandoff('not a url')).toBeNull();
    });
});

describe('landingTypeToWorkKind', () => {
    it('maps the home-page chips onto Work kinds', () => {
        expect(landingTypeToWorkKind('website')).toBe('website');
        expect(landingTypeToWorkKind('landing-page')).toBe('landing-page');
        expect(landingTypeToWorkKind('blog')).toBe('blog');
        expect(landingTypeToWorkKind('directory-website')).toBe('directory');
        expect(landingTypeToWorkKind('directory')).toBe('directory');
        expect(landingTypeToWorkKind('awesome-repo')).toBe('awesome-repo');
        expect(landingTypeToWorkKind(' Directory-Website ')).toBe('directory');
        expect(landingTypeToWorkKind('knowledge-base')).toBe('knowledge-base');
        expect(landingTypeToWorkKind('store')).toBe('store');
    });

    it('sends the Store chip through the prompt hand-off as its kind', () => {
        const handoff = readPromptHandoff(`${BASE}#prompt=Handmade%20mugs&type=store`);

        expect(handoff).toEqual({ prompt: 'Handmade mugs', kind: 'store', cleanedHref: BASE });
    });

    it('sends the Knowledge Base chip through the prompt hand-off as its kind', () => {
        const handoff = readPromptHandoff(`${BASE}#prompt=Help%20centre&type=knowledge-base`);

        expect(handoff).toEqual({
            prompt: 'Help centre',
            kind: 'knowledge-base',
            cleanedHref: BASE,
        });
    });

    it('leaves the kind to the platform default for chips without a generated kind', () => {
        // `company` is reserved for the Register-Company flow; `repo` and `app`
        // need a repository URL; the rest have no Work kind of their own yet.
        for (const type of ['company', 'mission', 'idea', 'repo', 'app', 'x', '']) {
            expect(landingTypeToWorkKind(type)).toBeUndefined();
        }
        expect(landingTypeToWorkKind(null)).toBeUndefined();
    });
});

describe('the name of a kind of Work', () => {
    const kindNames = englishTexts('onboarding.setup.kinds');

    it('is the one the home page used', () => {
        expect(kindNames('directory')).toBe('Directory website');
        expect(kindNames('landing-page')).toBe('Landing page');
        expect(kindNames('store')).toBe('Store');
        expect(kindNames('knowledge-base')).toBe('Knowledge base');
    });
});
