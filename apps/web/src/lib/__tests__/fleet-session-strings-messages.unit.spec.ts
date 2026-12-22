import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames, readLocaleBundle } from './locale-messages';

/**
 * The Fleet screens (`fleet`) were written in English only: no other bundle had the object at all.
 * These are the groups a person meets while working on a computer. Every leaf a screen reads must
 * exist in each bundle with its own text, and keep the English placeholders and format.
 */
const ROOT = 'fleet';

/** Leaves of each checked group in `en.json`. */
const ENGLISH_LEAF_COUNTS = {
    githubTrigger: 9,
    tools: 66,
    gitIdentity: 27,
    taskHandoff: 67,
    sessionGit: 154,
    checkouts: 144,
    palette: 6,
    nav: 1,
    placeholder: 15,
    overview: 34,
    empty: 4,
    states: 13,
    stateSentences: 19,
    history: 27,
    commands: 83,
    sessions: 282,
    actions: 23,
    logs: 88,
    files: 121,
    usage: 78,
    agents: 69,
};

/** Leaves of these groups that nothing in the app reads: the translated bundles leave them out. */
const NOT_READ = new Set<string>([
    'taskHandoff.palette',
    'overview.computers.nestedUnknownHost',
    'history.peak',
    'commands.description',
    'commands.card.fullOutputSoon',
    'sessions.start.computer',
    'sessions.start.agentLater',
    'sessions.start.checkouts',
    'sessions.start.newWorktree',
    'sessions.start.limit',
    'sessions.start.fieldCwd',
    'sessions.start.offline',
    'sessions.limits.viewers',
    'sessions.a11y.state',
    'sessions.a11y.card',
    'sessions.replay.open',
    'sessions.replay.storageFailed',
    'sessions.replay.close',
    'sessions.attention.peopleOnly',
    'logs.sources.outsideRoots',
    'logs.notices.fastLog',
    'logs.shortcuts.filter',
    'logs.shortcuts.pause',
    'logs.shortcuts.latest',
    'logs.shortcuts.clear',
    'logs.shortcuts.copy',
    'files.breadcrumb.up',
    'files.actions.copySoon',
    'files.operations.copyTo',
    'files.a11y.operations',
]);

/** Product names, code and bare placeholders read the same everywhere. */
const SAME_IN_EVERY_LOCALE = new Set<string>([
    'tools.capabilities.families.docker',
    'taskHandoff.dialog.subtitle',
    'sessionGit.prPill.label',
    'checkouts.row.reaperNote',
    'checkouts.gitLine.ahead',
    'checkouts.gitLine.behind',
    'nav.label',
    'overview.computers.noValue',
    'history.metrics.cpu',
    'commands.composer.placeholder',
    'commands.card.done',
    'commands.card.refused',
    'commands.errors.withHint',
    'sessions.providers.claudeCode',
    'sessions.providers.codex',
    'sessions.states.withQualifier',
    'sessions.start.folderPlaceholder',
    'sessions.detail.size',
    'sessions.detail.bandwidth',
    'sessions.list.dayHeading',
    'logs.groups.withCount',
    'logs.viewer.title',
    'files.operations.upload',
    'files.operations.copy',
    'files.operations.running',
    'files.operations.runningNoTotal',
    'usage.tab.agentSessions',
    'usage.schedule.none',
]);

/** Locales whose own word is spelled like the English one. */
const SAME_AS_ENGLISH_IN: Record<string, readonly string[]> = {
    'tools.capabilities.no': ['es', 'it'],
    'tools.capabilities.rungs.auto': ['fr'],
    'tools.capabilities.families.status': ['de', 'id', 'nl', 'pl', 'pt'],
    'tools.capabilities.families.nodes': ['nl'],
    'tools.capabilities.families.sessions': ['fr'],
    'tools.capabilities.families.desktop': ['de', 'id', 'it'],
    'tools.capabilities.families.logs': ['nl', 'pt'],
    'tools.capabilities.families.services': ['fr', 'nl'],
    'tools.capabilities.families.ports': ['de', 'fr'],
    'tools.capabilities.families.checkouts': ['de', 'es', 'fr', 'nl', 'pt'],
    'gitIdentity.card.name': ['de'],
    'gitIdentity.card.email': ['id', 'it', 'vi'],
    'gitIdentity.card.helper': ['de', 'id', 'it', 'nl'],
    'gitIdentity.confirm.name': ['de'],
    'gitIdentity.confirm.email': ['id', 'it', 'vi'],
    'taskHandoff.dialog.computer': ['de', 'it', 'nl'],
    'taskHandoff.dialog.agent': ['de', 'fr', 'nl', 'pl', 'vi'],
    'taskHandoff.dialog.checkout': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'vi'],
    'taskHandoff.dialog.online': ['de', 'it', 'nl'],
    'taskHandoff.dialog.offlineShort': ['de', 'it', 'nl'],
    'taskHandoff.reasons.offline': ['de', 'it', 'nl'],
    'taskHandoff.checkout.label': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'vi'],
    'taskHandoff.block.title': ['de', 'it', 'nl'],
    'taskHandoff.block.offline': ['nl'],
    'taskHandoff.chip.title': ['it'],
    'sessionGit.instructions.default': ['id'],
    'sessionGit.prPill.states.open': ['nl'],
    'sessionGit.changes.status.conflicted': ['nl'],
    'sessionGit.branch.label': ['de', 'it', 'nl', 'th'],
    'sessionGit.actions.button': ['fr'],
    'sessionGit.actions.labels.commit': ['id', 'vi'],
    'sessionGit.pullRequestDialog.bodyLabel': ['fr'],
    'sessionGit.ledger.cost': ['es', 'nl', 'pt'],
    'checkouts.hub.computerFilter': ['de', 'it', 'nl'],
    'checkouts.actions.fetch': [
        'bg',
        'de',
        'es',
        'fr',
        'id',
        'it',
        'nl',
        'pl',
        'pt',
        'ru',
        'uk',
        'vi',
    ],
    'checkouts.actions.pull': [
        'bg',
        'de',
        'es',
        'fr',
        'id',
        'it',
        'nl',
        'pl',
        'pt',
        'ru',
        'uk',
        'vi',
    ],
    'checkouts.actions.push': [
        'bg',
        'de',
        'es',
        'fr',
        'id',
        'it',
        'nl',
        'pl',
        'pt',
        'ru',
        'uk',
        'vi',
    ],
    'checkouts.actions.pullConfirm': [
        'bg',
        'de',
        'es',
        'fr',
        'id',
        'it',
        'nl',
        'pl',
        'pt',
        'ru',
        'uk',
        'vi',
    ],
    'checkouts.actions.pushConfirm': [
        'bg',
        'de',
        'es',
        'fr',
        'id',
        'it',
        'nl',
        'pl',
        'pt',
        'ru',
        'uk',
        'vi',
    ],
    'checkouts.group.work': ['id', 'pt', 'vi'],
    'checkouts.row.taskBadge': ['it'],
    'checkouts.row.containerBadge': ['de', 'it', 'nl', 'tr', 'vi'],
    'checkouts.disabled.offline': ['nl'],
    'checkouts.gitLine.worktree': [
        'ar',
        'bg',
        'es',
        'fr',
        'he',
        'hi',
        'id',
        'it',
        'nl',
        'pl',
        'pt',
        'ru',
        'th',
        'tr',
        'uk',
        'vi',
    ],
    'checkouts.gitLine.pr': [
        'ar',
        'bg',
        'de',
        'es',
        'fr',
        'he',
        'hi',
        'id',
        'it',
        'nl',
        'pl',
        'pt',
        'ru',
        'th',
        'tr',
        'uk',
        'vi',
    ],
    'checkouts.newDialog.where': ['de', 'it', 'nl'],
    'checkouts.newDialog.offline': ['de', 'it', 'nl'],
    'checkouts.newDialog.branch': ['de', 'it', 'nl', 'th'],
    'overview.computers.heading': ['nl'],
    'overview.computers.count': ['nl'],
    'overview.computers.cpu': [
        'ar',
        'bg',
        'de',
        'es',
        'fr',
        'he',
        'hi',
        'id',
        'it',
        'nl',
        'pl',
        'pt',
        'ru',
        'th',
        'tr',
        'uk',
        'vi',
    ],
    'overview.computers.memory': ['es', 'it', 'pt'],
    'overview.computers.disk': ['id', 'tr'],
    'overview.computers.listLabel': ['nl'],
    'states.online': ['de', 'it', 'nl'],
    'states.offline': ['de', 'it', 'nl'],
    'stateSentences.online': ['de', 'it', 'nl'],
    'stateSentences.offlineNever': ['de', 'it', 'nl'],
    'history.ranges.1h': ['es', 'fr', 'it', 'pt'],
    'history.ranges.24h': ['es', 'fr', 'it', 'pt'],
    'history.ranges.7d': ['es', 'nl', 'pl', 'pt'],
    'history.ranges.90d': ['es', 'nl', 'pl', 'pt'],
    'history.metrics.disk': ['id', 'tr'],
    'history.valuePercent': [
        'ar',
        'bg',
        'es',
        'he',
        'hi',
        'id',
        'it',
        'ja',
        'ko',
        'nl',
        'pl',
        'pt',
        'ru',
        'th',
        'uk',
        'vi',
        'zh',
    ],
    'commands.composer.timeoutMinutes': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'pt'],
    'commands.composer.folder': ['id', 'pl'],
    'commands.picker.reasons.offlineNever': ['de', 'it', 'nl'],
    'commands.recent.title': ['nl'],
    'sessions.providers.shell': [
        'ar',
        'bg',
        'de',
        'es',
        'fr',
        'he',
        'id',
        'it',
        'nl',
        'pt',
        'vi',
        'zh',
    ],
    'sessions.kinds.agent': ['de', 'fr', 'nl', 'pl', 'vi'],
    'sessions.states.reasonQuestion': ['fr'],
    'sessions.start.recent': ['nl'],
    'sessions.start.agentPick': ['de', 'fr', 'nl', 'pl', 'vi'],
    'sessions.detail.back': ['fr'],
    'sessions.agentBlock.title': ['fr'],
    'sessions.card.agent': [
        'ar',
        'bg',
        'de',
        'es',
        'he',
        'hi',
        'id',
        'it',
        'ja',
        'ko',
        'nl',
        'pl',
        'pt',
        'ru',
        'th',
        'tr',
        'uk',
        'vi',
    ],
    'sessions.card.agentFallback': ['de', 'fr', 'nl', 'pl', 'vi'],
    'sessions.board.heading': ['fr'],
    'sessions.board.toggleBoard': ['de'],
    'sessions.board.filterAgent': ['de', 'fr', 'nl', 'pl', 'vi'],
    'sessions.board.filterComputer': ['de', 'it', 'nl'],
    'sessions.list.week': ['nl'],
    'sessions.list.shells': ['de', 'es', 'fr', 'nl', 'pt'],
    'sessions.byComputer.online': ['de', 'it', 'nl'],
    'sessions.byComputer.offline': ['de', 'it', 'nl'],
    'sessions.byComputer.sessions': ['fr'],
    'logs.groups.system': ['de', 'pl'],
    'logs.groups.containers': ['nl'],
    'logs.groups.services': ['fr', 'nl'],
    'logs.kinds.file': ['id', 'it'],
    'logs.kinds.container': ['it', 'nl', 'tr', 'vi'],
    'logs.kinds.service': ['fr', 'nl'],
    'logs.sources.title': ['fr'],
    'logs.sources.every': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'pt'],
    'logs.viewer.live': ['de', 'nl'],
    'logs.viewer.levelError': ['es'],
    'logs.viewer.mergedTitle': ['fr'],
    'logs.states.offlineNever': ['nl'],
    'logs.a11y.region': ['id', 'it', 'nl', 'pl', 'pt'],
    'files.roots.checkout': ['es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'vi'],
    'files.breadcrumb.label': ['id', 'pl'],
    'files.grid.name': ['de'],
    'files.grid.kinds.file': ['id', 'it'],
    'files.grid.kinds.folder': ['id', 'pl'],
    'files.grid.kinds.link': ['nl', 'pt'],
    'files.footer.checkouts': ['es', 'fr', 'nl', 'pt'],
    'files.states.offlineNever': ['nl'],
    'files.copy.reasons.offline': ['de', 'it', 'nl'],
    'files.copy.folder': ['id', 'pl'],
    'usage.overview.offline': ['de', 'it', 'nl'],
    'usage.tab.offline': ['de', 'it', 'nl'],
    'usage.tab.sessions': ['fr'],
    'usage.tab.filterComputer': ['de', 'it', 'nl'],
    'usage.tab.filterModel': ['id', 'nl', 'pl', 'tr'],
    'usage.prices.model': ['id', 'nl', 'pl', 'tr'],
    'usage.prices.in': ['it'],
    'usage.prices.out': ['it'],
    'agents.title': ['fr', 'nl'],
};

const SAMPLE_NUMBER = 3;

type Tree = { [key: string]: string | Tree };
type Values = Record<string, string | number>;
type Translate = (key: string, values: Values) => string;

function at(root: Tree, path: string): string | Tree | undefined {
    let node: string | Tree | undefined = root;
    for (const key of path.split('.')) {
        if (node === undefined || typeof node === 'string') {
            return undefined;
        }
        node = node[key];
    }
    return node;
}

function leaves(node: string | Tree, path: string): string[] {
    if (typeof node === 'string') {
        return [path];
    }
    return Object.entries(node).flatMap(([key, value]) => leaves(value, `${path}.${key}`));
}

function mayMatchEnglish(path: string, locale: string): boolean {
    if (SAME_IN_EVERY_LOCALE.has(path)) {
        return true;
    }
    return SAME_AS_ENGLISH_IN[path]?.includes(locale) ?? false;
}

function matchedNames(message: string, pattern: RegExp): string[] {
    return [...message.matchAll(pattern)].map((match) => match[1]);
}

/** A number for each placeholder that selects a plural form, a recognizable token for the others. */
function sampleValues(message: string): Values {
    const values: Values = {};
    for (const name of matchedNames(message, /\{\s*([A-Za-z0-9_]+)\s*\}/g)) {
        values[name] = `[${name}]`;
    }
    for (const name of matchedNames(message, /\{\s*([A-Za-z0-9_]+)\s*,/g)) {
        values[name] = SAMPLE_NUMBER;
    }
    return values;
}

function usesIcuArguments(message: string): boolean {
    return /\{\s*[A-Za-z0-9_]+\s*,/.test(message);
}

function withSampleValues(message: string, values: Values): string {
    return message.replace(/\{\s*([A-Za-z0-9_]+)\s*\}/g, (_, name: string) => String(values[name]));
}

function tokensIn(rendered: string): string[] {
    return rendered.match(/\[[A-Za-z0-9_]+\]/g) ?? [];
}

function translator(locale: string, onError: (message: string) => void): Translate {
    return createTranslator({
        locale,
        messages: localeMessages(locale),
        onError: (error) => onError(error.message),
    }) as unknown as Translate;
}

const en = readLocaleBundle('en') as Tree;
const groups = Object.keys(ENGLISH_LEAF_COUNTS);
const englishLeaves = groups.flatMap((group) => leaves(at(en, `${ROOT}.${group}`) as Tree, group));
const readLeaves = englishLeaves.filter((path) => !NOT_READ.has(path));
const translatedLocales = localeNames().filter((locale) => locale !== 'en');

describe('Fleet session strings', () => {
    it('reads the checked groups from en.json', () => {
        expect(localeNames()).toHaveLength(21);
        const counts = groups.map((group) => {
            const root = `${group}.`;
            const inGroup = englishLeaves.filter((path) => path === group || path.startsWith(root));
            return [group, inGroup.length];
        });
        expect(Object.fromEntries(counts)).toEqual(ENGLISH_LEAF_COUNTS);

        const listed = [...NOT_READ, ...SAME_IN_EVERY_LOCALE, ...Object.keys(SAME_AS_ENGLISH_IN)];
        for (const path of listed) {
            expect(englishLeaves, path).toContain(path);
        }
    });

    it.each(translatedLocales)('is translated in %s', (locale) => {
        const bundle = readLocaleBundle(locale) as Tree;
        const errors: string[] = [];
        const translate = translator(locale, (message) => errors.push(message));
        const translateEnglish = translator('en', (message) => errors.push(message));

        for (const path of readLeaves) {
            const key = `${ROOT}.${path}`;
            const english = at(en, key) as string;
            const message = at(bundle, key);
            expect(typeof message, `${locale}: ${path} is missing`).toBe('string');
            const text = message as string;
            if (!mayMatchEnglish(path, locale)) {
                expect(text, `${locale}: ${path} is the English text`).not.toBe(english);
            }

            const values = sampleValues(english);
            const rendered = translate(key, values);
            for (const token of tokensIn(translateEnglish(key, values))) {
                expect(rendered, `${locale}: ${path} drops ${token}`).toContain(token);
            }
            if (!usesIcuArguments(text)) {
                expect(rendered, `${locale}: ${path}`).toBe(withSampleValues(text, values));
            }
        }

        expect(errors).toEqual([]);
    });
});
