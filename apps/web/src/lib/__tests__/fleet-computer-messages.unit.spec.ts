import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames, readLocaleBundle } from './locale-messages';

/**
 * The computer half of the Fleet pages (the top-level `fleet` object) existed only in en.json,
 * so every translated page showed it in English: its health and history, waking it, the live
 * link, its consents, the node upgrade, the computer page and its settings, schedules, services,
 * processes, ports, Docker, virtual computers, the desktop view, cloud computers and the Actions
 * runners and jobs. Every leaf the pages render must exist in each bundle with its own text,
 * keep the English placeholders and format.
 */
const ROOT = 'fleet';
const GROUPS = [
    'hub',
    'fixCommands',
    'health',
    'wake',
    'os',
    'computers',
    'settingsLink',
    'link',
    'consents',
    'upgrade',
    'computer',
    'schedules',
    'services',
    'processes',
    'ports',
    'operations',
    'docker',
    'virtual',
    'desktop',
    'cloud',
    'runners',
];
const ENGLISH_LEAF_COUNT = 1295;

/** Leaves of these groups that no component reads: they stay in en.json only. */
const NOT_RENDERED = new Set([
    'runners.install.permissionMissing',
    'runners.install.grantAccess',
    'runners.install.checkAgain',
    'link.noConsent',
    'link.channels',
    'health.justNow',
    'ports.tunnel.egressBilled',
    'docker.compose.arrives',
    'cloud.block.pluginDisabled',
    'fixCommands.wake',
    'wake.heading',
    'wake.shortcut',
    'computers.heading',
]);

/** Example values, bare placeholders and names, the same in every language. */
const SAME_IN_EVERY_LOCALE = new Set([
    'cloud.block.line',
    'cloud.create.sizeSpec',
    'cloud.create.softwareNames.claudeCode',
    'cloud.create.softwareNames.codex',
    'cloud.create.softwareNames.docker',
    'cloud.create.softwareNames.node',
    'computer.settings.policy.families.docker.label',
    'computer.tabs.docker',
    'docker.columns.project',
    'docker.family',
    'docker.runsHere.open',
    'docker.tabs.compose',
    'docker.title',
    'fixCommands.resetTooltip',
    'health.refreshCommand',
    'hub.tabsLabel',
    'hub.title',
    'os.darwin',
    'os.linux',
    'os.other',
    'os.win32',
    'ports.https',
    'processes.columns.pid',
    'runners.install.labelsPlaceholder',
    'runners.jobs.run',
    'schedules.agentSessions.row',
    'schedules.statuses.done',
    'services.risk.docker',
    'virtual.row.size',
    'virtual.row.sizeWithDisk',
]);

/** Locales whose own word is spelled like the English one. */
const SAME_AS_ENGLISH_IN: Record<string, readonly string[]> = {
    'cloud.block.title': ['de', 'fr', 'id', 'it', 'nl'],
    'cloud.create.name': ['de'],
    'cloud.create.provider': ['it', 'nl'],
    'cloud.create.region': ['de', 'pl'],
    'cloud.create.software': ['de', 'es', 'it', 'nl', 'pt'],
    'cloud.progress.online': ['de', 'it', 'nl'],
    'cloud.usage.columns.name': ['de', 'it', 'nl'],
    'computer.header.desktop': ['de', 'id', 'it'],
    'computer.overview.facts.platform': ['id', 'nl', 'tr'],
    'computer.settings.moreSettingsLink': ['nl'],
    'computer.settings.policy.families.checkouts.label': ['de', 'es', 'fr', 'nl', 'pt'],
    'computer.settings.policy.families.desktop.label': ['de', 'id', 'it'],
    'computer.settings.policy.families.logs.label': ['nl', 'pt'],
    'computer.settings.policy.families.ports.label': ['de', 'fr'],
    'computer.settings.policy.families.services.label': ['fr', 'nl'],
    'computer.settings.policy.families.sessions.label': ['fr'],
    'computer.shortcuts.kbd.end': [
        'ar',
        'bg',
        'he',
        'hi',
        'id',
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
        'zh',
    ],
    'computer.shortcuts.kbd.home': [
        'ar',
        'bg',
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
        'zh',
    ],
    'computer.tabs.checkouts': ['de', 'es', 'fr', 'nl', 'pt'],
    'computer.tabs.desktop': ['de', 'id', 'it'],
    'computer.tabs.logs': ['nl', 'pt'],
    'computer.tabs.ports': ['de', 'fr'],
    'computer.tabs.services': ['fr', 'nl'],
    'computer.tabs.sessions': ['fr'],
    'computer.tabsLabel': ['de', 'it', 'nl'],
    'desktop.displays.virtual': ['es', 'id', 'pt'],
    'desktop.live': ['de', 'nl'],
    'desktop.paste.shortcut': [
        'ar',
        'bg',
        'he',
        'hi',
        'id',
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
        'zh',
    ],
    'desktop.recordings.back1': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'pt'],
    'desktop.recordings.back10': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'pt'],
    'desktop.recordings.forward1': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'pt'],
    'desktop.recordings.forward10': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'pt'],
    'desktop.unavailable.offline.title': ['nl'],
    'docker.columns.actions': ['fr'],
    'docker.columns.cpu': [
        'bg',
        'de',
        'es',
        'fr',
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
        'zh',
    ],
    'docker.columns.image': ['de', 'fr', 'id', 'nl', 'vi'],
    'docker.columns.name': ['de'],
    'docker.columns.ports': ['de', 'fr'],
    'docker.compose.columns.image': ['de', 'fr', 'id', 'nl', 'vi'],
    'docker.compose.columns.ports': ['de', 'fr'],
    'docker.compose.columns.service': ['fr', 'nl'],
    'docker.compose.columns.volumes': ['de', 'fr', 'he', 'nl', 'pt'],
    'docker.compose.logs': ['nl', 'pt'],
    'docker.done': [
        'ar',
        'bg',
        'de',
        'es',
        'he',
        'id',
        'it',
        'ko',
        'nl',
        'pl',
        'pt',
        'ru',
        'tr',
        'uk',
        'vi',
    ],
    'docker.images.columns.tag': ['de', 'fr', 'id', 'nl', 'vi'],
    'docker.logs': ['nl', 'pt'],
    'docker.runDialog.envName': ['de'],
    'docker.runDialog.image': ['de', 'fr', 'id', 'nl', 'vi'],
    'docker.runDialog.name': ['de'],
    'docker.runDialog.volumes': ['de', 'fr', 'he', 'nl', 'pt'],
    'docker.tabs.containers': ['nl'],
    'docker.tabs.images': ['de', 'fr', 'nl'],
    'health.cellCpu': ['id', 'vi'],
    'health.cellDisk': ['id', 'tr'],
    'health.cpu': [
        'bg',
        'de',
        'es',
        'fr',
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
        'zh',
    ],
    'health.disk': ['id', 'tr'],
    'health.duration.days': ['es', 'pl', 'pt'],
    'health.duration.hours': ['de', 'es', 'fr', 'it', 'pl', 'pt'],
    'health.duration.minutes': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'pt'],
    'health.gpu': [
        'bg',
        'de',
        'es',
        'fr',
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
        'zh',
    ],
    'health.no': ['es', 'it'],
    'health.percentValue': [
        'ar',
        'bg',
        'de',
        'es',
        'fr',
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
    'health.refreshOffline': ['nl'],
    'health.services': ['fr', 'nl'],
    'hub.tabs.checkouts': ['de', 'es', 'fr', 'nl', 'pt'],
    'hub.tabs.computers': ['nl'],
    'hub.tabs.sessions': ['fr'],
    'ports.live': ['de', 'nl'],
    'ports.preview.live': ['de', 'nl'],
    'ports.servers.title': ['nl'],
    'processes.columns.actions': ['fr'],
    'processes.columns.cpu': [
        'bg',
        'de',
        'es',
        'fr',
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
        'zh',
    ],
    'processes.columns.name': ['de'],
    'processes.gpu.label': [
        'bg',
        'de',
        'es',
        'fr',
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
        'zh',
    ],
    'processes.gpu.numbered': [
        'bg',
        'de',
        'es',
        'fr',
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
        'zh',
    ],
    'processes.gpu.title': ['de'],
    'runners.install.labels': ['nl'],
    'runners.install.organisations': ['fr'],
    'runners.install.repositories': ['de', 'nl'],
    'runners.jobs.watched.organisation': ['fr'],
    'runners.jobs.watched.repository': ['it', 'nl'],
    'runners.row.job': ['he', 'hi', 'id', 'ko', 'nl', 'pt', 'th', 'tr', 'vi', 'zh'],
    'runners.row.labels': ['de', 'nl'],
    'runners.row.logs': ['nl', 'pt'],
    'runners.row.modes.service': ['fr', 'nl'],
    'runners.row.states.offline': ['de', 'it', 'nl'],
    'runners.row.version': ['bg', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'vi'],
    'schedules.cadence.minutes': ['fr'],
    'schedules.dialog.agent': ['de', 'fr', 'nl', 'pl', 'vi'],
    'schedules.dialog.checkout': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'vi'],
    'schedules.dialog.computer': ['de', 'it', 'nl'],
    'schedules.dialog.folder': ['id', 'pl'],
    'schedules.dialog.name': ['de'],
    'schedules.dialog.prompt': ['de', 'es', 'fr', 'id', 'it', 'nl', 'pl', 'pt', 'vi'],
    'schedules.glyphs.active': ['fr'],
    'schedules.history.output': ['it'],
    'services.columns.actions': ['fr'],
    'services.columns.cpu': [
        'bg',
        'de',
        'es',
        'fr',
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
        'zh',
    ],
    'services.columns.name': ['de'],
    'services.family': ['fr', 'nl'],
    'services.heading': ['fr', 'nl'],
    'services.log': ['id', 'it', 'nl', 'pl', 'pt'],
    'services.manual': ['es', 'id', 'pt'],
    'services.title': ['fr', 'nl'],
    'virtual.create.cpus': ['de', 'pt'],
    'virtual.create.disk': ['id', 'tr'],
    'virtual.create.groupContainer': ['de', 'it', 'nl', 'tr', 'vi'],
    'virtual.create.groupVm': ['de', 'es', 'fr', 'id', 'it', 'ja', 'ko', 'nl', 'pt', 'vi'],
    'virtual.create.host': ['de', 'es', 'id', 'it', 'nl', 'pl', 'pt'],
    'virtual.create.name': ['de'],
    'virtual.create.system': ['de', 'pl'],
    'virtual.progress.online': ['de', 'it', 'nl'],
    'virtual.reasons.offline': ['nl'],
    'virtual.resize.cpus': ['de', 'pt'],
    'virtual.state.running': ['de', 'it', 'nl'],
};

/** Placeholders that select a plural form. */
const NUMERIC_VALUES = { count: 3, running: 4, runs: 5, total: 6, value: 7 };

type Tree = { [key: string]: string | Tree };
type Values = Record<string, string | number>;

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

function leaves(node: Tree, prefix: string): string[] {
    return Object.entries(node).flatMap(([key, value]) => {
        const path = `${prefix}.${key}`;
        if (typeof value === 'string') {
            return [path];
        }
        return leaves(value, path);
    });
}

function relative(path: string): string {
    return path.slice(ROOT.length + 1);
}

function mayMatchEnglish(path: string, locale: string): boolean {
    if (SAME_IN_EVERY_LOCALE.has(relative(path))) {
        return true;
    }
    return SAME_AS_ENGLISH_IN[relative(path)]?.includes(locale) ?? false;
}

function placeholders(message: string): string[] {
    return [
        ...new Set([...message.matchAll(/\{\s*([A-Za-z0-9_]+)\s*[,}]/g)].map((match) => match[1])),
    ];
}

function isNumeric(name: string): boolean {
    return name in NUMERIC_VALUES;
}

/** A recognizable token for each text placeholder, the numbers for the numeric ones. */
function sampleValues(names: string[]): Values {
    const values: Values = { ...NUMERIC_VALUES };
    for (const name of names) {
        if (!isNumeric(name)) {
            values[name] = `[${name}]`;
        }
    }
    return values;
}

function usesIcuArguments(message: string): boolean {
    return /\{\s*[A-Za-z0-9_]+\s*,/.test(message);
}

function withSampleValues(message: string, values: Values): string {
    return message.replace(/\{\s*([A-Za-z0-9_]+)\s*\}/g, (_, name: string) => String(values[name]));
}

/**
 * The sample tokens an English render shows. A plural option's text such as `one {links}` looks
 * like a placeholder to the pattern above, but it renders as plain text, so it is not expected.
 */
function tokensIn(rendered: string): string[] {
    return rendered.match(/\[[A-Za-z0-9_]+\]/g) ?? [];
}

const en = readLocaleBundle('en') as Tree;
const paths = GROUPS.flatMap((group) =>
    leaves(at(en, `${ROOT}.${group}`) as Tree, `${ROOT}.${group}`),
).filter((path) => !NOT_RENDERED.has(relative(path)));
const translateEnglish = createTranslator({
    locale: 'en',
    messages: localeMessages('en'),
}) as unknown as (key: string, values: Values) => string;
const translatedLocales = localeNames().filter((locale) => locale !== 'en');

describe('Fleet computer strings', () => {
    it('reads the Fleet computer leaves from en.json', () => {
        expect(localeNames()).toHaveLength(21);
        expect(paths).toHaveLength(ENGLISH_LEAF_COUNT);
        for (const key of [...SAME_IN_EVERY_LOCALE, ...Object.keys(SAME_AS_ENGLISH_IN)]) {
            expect(paths, key).toContain(`${ROOT}.${key}`);
        }
    });

    it.each(translatedLocales)('is translated in %s', (locale) => {
        const bundle = readLocaleBundle(locale) as Tree;
        const errors: string[] = [];
        const translate = createTranslator({
            locale,
            messages: localeMessages(locale),
            onError: (error) => errors.push(error.message),
        }) as unknown as (key: string, values: Values) => string;

        for (const path of paths) {
            const english = at(en, path) as string;
            const message = at(bundle, path);
            expect(typeof message, `${locale}: ${path} is missing`).toBe('string');
            const text = message as string;
            if (!mayMatchEnglish(path, locale)) {
                expect(text, `${locale}: ${path} is the English text`).not.toBe(english);
            }

            const values = sampleValues(placeholders(english));
            const rendered = translate(path, values);
            for (const token of tokensIn(translateEnglish(path, values))) {
                expect(rendered, `${locale}: ${path} drops ${token}`).toContain(token);
            }
            if (!usesIcuArguments(text)) {
                expect(rendered, `${locale}: ${path}`).toBe(withSampleValues(text, values));
            }
        }

        expect(errors).toEqual([]);
    });
});
