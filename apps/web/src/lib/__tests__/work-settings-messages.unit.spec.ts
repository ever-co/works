import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { localeMessages, localeNames, readLocaleBundle } from './locale-messages';

/**
 * The Work settings page (`dashboard.workDetail.settings`) read English, or fell back to it, in
 * every translated locale: budgets and usage, the hosted Work SI, the directory chat, Task
 * isolation, the default Agent, quality gates, activity sync, external references, website
 * configuration and advanced prompts. Every leaf must exist in each bundle with its own text,
 * keep the English placeholders and format. The App Works parts of the page (app spec, App
 * Launcher exposure, app checks, deleting an App Work) are not covered here.
 */
const ROOT = 'dashboard.workDetail.settings';
const APP_WORKS_GROUPS = ['appSpec', 'appLauncher', 'qualityGates.appChecks'];
const APP_WORKS_LEAF_PREFIX = 'deleteApp';
const ENGLISH_LEAF_COUNT = 503;

/** The Mission page sends people to this setting by its heading. */
const TASK_ISOLATION_HEADING = `${ROOT}.taskIsolation.title`;
const MISSION_ISOLATION_NOTE = 'dashboard.missionDetail.output.repoIsolationOff';

/** Example values, brand and feature names, and file names: the same text everywhere. */
const SAME_IN_EVERY_LOCALE = new Set([
    'externalRefs.kinds.chat-channel.placeholder',
    'externalRefs.kinds.doc-database.placeholder',
    'externalRefs.kinds.meeting.placeholder',
    'externalRefs.kinds.tracker-team.placeholder',
    'websiteConfig.sections.siteUrl.placeholder',
    'workSi.feedback.work',
    'workSi.member.title',
    'workSi.training.provider.runpod',
    'workSi.training.provider.tinker',
    'worksConfig.sourceTypes.worksConfig',
]);

/** Locales whose own word is spelled like the English one. */
const SAME_AS_ENGLISH_IN: Record<string, readonly string[]> = {
    'activitySync.defaultBadge': ['id'],
    'activitySync.modes.pull.label': ['de', 'es', 'fr', 'it'],
    'activitySync.modes.push.label': ['de', 'es', 'fr', 'it'],
    'budgets.pluginCaps.pluginIdLabel': ['de', 'es', 'fr', 'id', 'it', 'pt', 'vi'],
    'budgets.spendByPlugin.columnPlugin': ['de', 'es', 'fr', 'id', 'it', 'pt', 'vi'],
    'committer.title': ['tr'],
    communityPrProcessing: ['th'],
    description: ['fr'],
    'externalRefs.kinds.meeting.label': ['de'],
    repositoryTypeSuffix: ['it', 'nl'],
    'repositoryTypes.data': ['id', 'nl'],
    'repositoryTypes.website': ['de', 'nl'],
    'tabs.budgets': ['de', 'fr'],
    'tabs.general': ['es'],
    'websiteConfig.sections.global.collections': ['fr'],
    'websiteConfig.sections.global.tags': ['de', 'nl', 'pt'],
    'websiteConfig.sections.header.layoutHome1': ['it'],
    'websiteConfig.sections.header.layoutHome2': ['it'],
    'websiteConfig.sections.header.layoutHome3': ['it'],
    'websiteConfig.sections.header.paginationStandard': ['de', 'fr', 'it'],
    'websiteConfig.sections.header.themeSystem': ['de'],
    'websiteConfig.tabs.footer': ['de', 'id'],
    'websiteConfig.tabs.general': ['es'],
    'websiteConfig.tabs.header': ['de', 'id'],
    'worksConfig.fields.model': ['id', 'nl', 'pl', 'tr'],
    'worksConfig.fields.providers': ['nl'],
    'worksConfig.sourceTypes.awesomeReadme': ['nl', 'ru'],
};

/** Placeholders that select a plural form or format a number. */
const NUMERIC_VALUES = { count: 3, remaining: 2, attempt: 4 };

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

function isAppWorksLeaf(path: string): boolean {
    const key = relative(path);
    const inAppGroup = APP_WORKS_GROUPS.some(
        (group) => key === group || key.startsWith(`${group}.`),
    );
    const isAppDeletion = key.startsWith(APP_WORKS_LEAF_PREFIX);
    return inAppGroup || isAppDeletion;
}

function mayMatchEnglish(path: string, locale: string): boolean {
    const key = relative(path);
    if (SAME_IN_EVERY_LOCALE.has(key)) {
        return true;
    }
    return SAME_AS_ENGLISH_IN[key]?.includes(locale) ?? false;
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

const en = readLocaleBundle('en') as Tree;
const paths = leaves(at(en, ROOT) as Tree, ROOT).filter((path) => !isAppWorksLeaf(path));
const translatedLocales = localeNames().filter((locale) => locale !== 'en');

describe('Work settings strings', () => {
    it('reads the Work settings leaves from en.json', () => {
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

            const names = placeholders(english);
            const values = sampleValues(names);
            const rendered = translate(path, values);
            for (const name of names.filter((name) => !isNumeric(name))) {
                expect(rendered, `${locale}: ${path} drops {${name}}`).toContain(`[${name}]`);
            }
            if (!usesIcuArguments(text)) {
                expect(rendered, `${locale}: ${path}`).toBe(withSampleValues(text, values));
            }
        }

        expect(errors).toEqual([]);
    });

    it.each(translatedLocales)(
        'names the Task isolation heading in the Mission output note in %s',
        (locale) => {
            const bundle = readLocaleBundle(locale) as Tree;
            const heading = at(bundle, TASK_ISOLATION_HEADING) as string;
            const note = at(bundle, MISSION_ISOLATION_NOTE) as string;

            expect(note).toContain(heading);
            expect(note).not.toContain(at(en, TASK_ISOLATION_HEADING));
        },
    );
});
