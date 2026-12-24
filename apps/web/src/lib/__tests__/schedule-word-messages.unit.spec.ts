import { describe, expect, it } from 'vitest';
import { textsOf } from './locale-messages';

/** The word each of these languages has on the Schedules page, for the thing and for "to schedule". */
const WORDS: Record<string, RegExp> = {
    it: /pianific/i,
    ko: /일정|예약/,
    nl: /plan/i,
};

/** Words for a schedule that some of them used next to it. */
const OTHER_WORDS: Record<string, RegExp> = {
    it: /programmazion|programmat[aeio]\b|programmare|\bprogramma\b/i,
    ko: /스케줄/,
    nl: /schema/i,
};

/** Texts in which such a word means something else and stays. */
const OTHER_MEANINGS: Record<string, string[]> = {
    it: [
        // "Programmazione" is coding.
        'dashboard.missionsPage.quickAdd.examples.aiCodingAssistants',
        'dashboard.ideasPage.quickAdd.placeholder',
        'dashboard.ideasPage.quickAdd.examples.aiCodingAgents',
        'dashboard.newPage.examples.mission.aiCodingAssistants',
        'dashboard.newPage.examples.idea.aiCodingAgents',
        'dashboard.newPage.examples.directory.codingAssistants',
        'layout.auth.feature.subtitle',
        // "Programma" is a program, or what a day or an event holds.
        'dashboard.newPage.examples.landing-page.webinar',
        'dashboard.home.block.names.today',
        'dashboard.soon.emptyTitle',
        'dashboard.soon.nothingElse',
        'fleet.placeholder.tracker',
        'fleet.computer.placeholder.tracker',
        'fleet.virtual.watch.opened',
        'fleet.virtual.watch.failed',
    ],
    ko: [],
    nl: [
        // The schema of a database or of a form, and "op schema" for a goal that is on track.
        'dashboard.missionsPage.buildOnApp.rules',
        'dashboard.settings.jobRuntime.credentials.jsonHelper',
        'dashboard.settings.jobRuntime.pgboss.fields.schemaLabel',
        'dashboard.settings.jobRuntime.pgboss.fields.schemaHelper',
        'dashboard.agentsPage.scorecard.statuses.onTrack',
        // What a thermostat has.
        'dashboard.newPage.examples.knowledge-base.smartThermostat',
    ],
};

/** The agenda of a day, a thermostat, and a sentence that says "regularly" in Korean. */
const NOT_OUR_SCHEDULE = new Set([
    'dashboard.home.block.names.today',
    'dashboard.newPage.examples.knowledge-base.smartThermostat',
    'dashboard.workDetail.items.sourceValidationSettings.subtitle',
]);

/** Texts of App Works that change on their own, all in one go. */
const APP_WORKS = /\.(appChecks|appDeploy|appLauncher|appSpec)\./;

/** What a page fills in is a name in the code: "{schedule}". */
const FILLED_IN = /\{\s*\w+\s*[,}]/g;

function textsToCheck(locale: string): [path: string, text: string][] {
    return textsOf(locale)
        .filter(([path]) => !APP_WORKS.test(path))
        .map(([path, text]) => [path, text.replace(FILLED_IN, '')]);
}

describe('the word for a schedule', () => {
    const naming = new Set(
        textsToCheck('en')
            .filter(([path]) => !NOT_OUR_SCHEDULE.has(path))
            .filter(([, text]) => /\bschedules?\b/i.test(text))
            .map(([path]) => path),
    );

    it.each(Object.entries(WORDS))('is in every %s text that names one', (locale, word) => {
        const without = textsToCheck(locale)
            .filter(([path]) => naming.has(path))
            .filter(([, text]) => !word.test(text));

        expect(naming.size).toBeGreaterThan(0);
        expect(without).toEqual([]);
    });

    it.each(Object.entries(OTHER_WORDS))('is the same in every text in %s', (locale, others) => {
        const otherWord = textsToCheck(locale)
            .filter(([, text]) => others.test(text))
            .map(([path]) => path)
            .filter((path) => !OTHER_MEANINGS[locale].includes(path));

        expect(otherWord).toEqual([]);
    });
});
