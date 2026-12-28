import { describe, expect, it, vi } from 'vitest';
import type { WorkspaceSearchResponse } from '@ever-works/contracts/api';
import type { HelpArticleMeta } from '@/lib/help/help-types';
import { createEnTranslator } from '../__tests__/en-translator';
import { findHelpArticles, helpSection, PALETTE_HELP_ROWS } from './help.source';
import { buildPaletteSections, type BuildPaletteSectionsInput } from './sections';

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn() }),
    usePathname: () => '/',
}));

const t = createEnTranslator();

function article(id: string, title: string, headings: string[] = []): HelpArticleMeta {
    return {
        id,
        section: 'your-agents',
        order: 1,
        title,
        label: title,
        summary: '',
        keywords: [],
        documents: [],
        related: [],
        reviewedAt: '2026-12-01',
        source: `docs/${id}.md`,
        docsUrl: `https://docs.example.com/${id}`,
        headings: headings.map((text) => ({
            id: text.toLowerCase().replaceAll(' ', '-'),
            text,
            level: 2 as const,
        })),
    };
}

const PLUGINS = article('plugins', 'Plugins', ['Settings and credentials']);
const SETTINGS = article('settings', 'Settings map');
const GOALS = article('goals', 'Goals');
const MANUAL = [GOALS, PLUGINS, SETTINGS];

const RECORD_FOUND: WorkspaceSearchResponse = {
    query: 'goals',
    groups: [
        {
            kind: 'task',
            total: 1,
            hits: [
                {
                    id: 'task:t1',
                    kind: 'task',
                    sourceId: 't1',
                    title: 'Write down the goals',
                    subtitle: null,
                    statusLabel: null,
                    destination: '/tasks/t1',
                    score: 40,
                    matchReason: 'contains',
                    updatedAt: null,
                },
            ],
        },
    ],
    degradedKinds: [],
    servedBy: 'fanout',
    tookMs: 1,
} as WorkspaceSearchResponse;

function kinds(overrides: Partial<BuildPaletteSectionsInput>): string[] {
    const sections = buildPaletteSections({
        t,
        locale: 'en',
        query: 'goals',
        filter: null,
        commandContext: { t } as unknown as BuildPaletteSectionsInput['commandContext'],
        commands: [],
        screens: [],
        recents: [],
        response: null,
        settled: false,
        helpArticles: MANUAL,
        ...overrides,
    });
    return sections.map((section) => section.kind);
}

describe('articles found for the palette', () => {
    it('open at the heading that fits, and name their part of the manual otherwise', () => {
        const [byHeading] = helpSection(t, 'credentials', MANUAL)?.rows ?? [];
        expect(byHeading.title).toBe('Plugins');
        expect(byHeading.subtitle).toBe('Settings and credentials');
        expect(byHeading.action).toEqual({
            type: 'helpArticle',
            articleId: 'plugins',
            headingId: 'settings-and-credentials',
        });

        const section = helpSection(t, 'goals', MANUAL);
        expect(section?.heading).toBe('Help');
        expect(section?.rows[0].subtitle).toBe('Your agents');
    });

    it('fit when they hold every word, in any order', () => {
        expect(findHelpArticles('credentials plugins', MANUAL).map((r) => r.article.id)).toEqual([
            'plugins',
        ]);
        expect(findHelpArticles('credentials goals', MANUAL)).toEqual([]);
    });

    it('are at most three, the best first', () => {
        const many = [1, 2, 3, 4].map((n) => article(`a${n}`, `About goals ${n}`));
        const found = findHelpArticles('goals', [...many, GOALS]);
        expect(found).toHaveLength(PALETTE_HELP_ROWS);
        expect(found[0].article.id).toBe('goals');
    });

    it('are none for one letter or for words the manual does not hold', () => {
        expect(helpSection(t, 'g', MANUAL)).toBeNull();
        expect(helpSection(t, 'zebra', MANUAL)).toBeNull();
    });
});

describe('the place of the Help group', () => {
    it('is under the records of the workspace, even for an exact title', () => {
        expect(kinds({ response: RECORD_FOUND, settled: true })).toEqual(['task', 'help']);
    });

    it('is above the last ways out when nothing else was found', () => {
        expect(kinds({ settled: true })).toEqual(['help', 'fallback']);
        expect(kinds({ settled: true, query: 'zebra' })).toEqual(['fallback']);
    });

    it('waits for the server while it would be the first row, and works without a connection', () => {
        expect(kinds({ isAnswerPending: true })).toEqual([]);
        expect(kinds({ isAnswerPending: false })).toEqual(['help']);
    });

    it('is gone while the palette shows one group only', () => {
        expect(kinds({ filter: 'task', response: RECORD_FOUND, settled: true })).toEqual(['task']);
    });
});
