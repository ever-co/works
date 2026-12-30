import { createTranslator } from 'next-intl';
import { expect, it } from 'vitest';
import { describeAreaStrings } from './area-strings';
import { localeNames, readLocaleBundle } from './locale-messages';

/**
 * The Work settings page (`dashboard.workDetail.settings`) read English, or fell back to it, in
 * every translated locale: budgets and usage, the hosted Work SI, the directory chat, Task
 * isolation, the default Agent, quality gates, activity sync, external references, website
 * configuration and advanced prompts. Every leaf must exist in each bundle with its own text,
 * keep the English placeholders and format. The App Works parts of the page (app spec, App
 * Launcher exposure, app checks) are not covered here; the dialog that deletes an App Work is.
 */
describeAreaStrings({
    name: 'Work settings',
    root: 'dashboard.workDetail.settings',
    /** Example values, brand and feature names, and file names: the same text everywhere. */
    sameInEveryLocale: [
        'deleteAppPreviewSize',
        'deleteAppTargetEverWorksApps',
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
    ],
    /** Locales whose own word is spelled like the English one. */
    sameAsEnglishIn: {
        'activitySync.defaultBadge': ['id'],
        'activitySync.modes.pull.label': ['de', 'es', 'fr', 'it'],
        'activitySync.modes.push.label': ['de', 'es', 'fr', 'it'],
        'budgets.pluginCaps.pluginIdLabel': ['de', 'fr', 'id', 'it', 'pt', 'vi'],
        'budgets.spendByPlugin.columnPlugin': ['de', 'fr', 'id', 'it', 'pt', 'vi'],
        'committer.title': ['tr'],
        communityPrProcessing: ['th'],
        deleteAppPreviewComponent: ['de', 'nl', 'vi'],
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
        'communityPrStatus.repository': ['de', 'it', 'nl'],
    },
    /** The App Works parts of the page. */
    leftOut: ['appSpec', 'appLauncher', 'qualityGates.appChecks'],
    leafCount: 581,
    /** Placeholders that select a plural form or format a number. */
    numericValues: { count: 3, remaining: 2, attempt: 4 },
});

/** The Mission page sends people to this setting by its heading. */
const TASK_ISOLATION_HEADING = 'dashboard.workDetail.settings.taskIsolation.title';
const MISSION_ISOLATION_NOTE = 'dashboard.missionDetail.output.repoIsolationOff';
const translatedLocales = localeNames().filter((locale) => locale !== 'en');

type RawText = (key: string) => string;

/** The text of `path` as the bundle of `locale` writes it. */
function bundleText(locale: string, path: string): string {
    const translator = createTranslator({ locale, messages: readLocaleBundle(locale) });
    const raw = translator.raw as unknown as RawText;
    return raw(path);
}

it.each(translatedLocales)(
    'names the Task isolation heading in the Mission output note in %s',
    (locale) => {
        const heading = bundleText(locale, TASK_ISOLATION_HEADING);
        const note = bundleText(locale, MISSION_ISOLATION_NOTE);

        expect(note).toContain(heading);
        expect(note).not.toContain(bundleText('en', TASK_ISOLATION_HEADING));
    },
);
