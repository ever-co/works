import { checkTranslatedStrings } from './translated-strings-check';

/**
 * The onboarding steps for the chat apps, the role and team size, the first team of agents and its setup
 * were in English on translated pages.
 */
checkTranslatedStrings({
    name: 'onboarding strings',
    roots: ['onboarding'],
    unused: [
        'onboarding.rosterStep.skip',
        'onboarding.rosterStep.noRolesAction',
        'onboarding.rosterStep.copyNote',
        'onboarding.provisioning.continue',
        'onboarding.provisioning.seePlans',
        'onboarding.provisioning.finishLater',
        'onboarding.provisioning.inFlight',
        'onboarding.provisioning.skillWarning',
        'onboarding.introduction.openAgents',
    ],
    minimumLeaves: 268,
    sameInEveryLocale: [
        'onboarding.communicationStep.slack.name',
        'onboarding.communicationStep.discord.name',
    ],
    sameAsEnglishIn: {
        'onboarding.communicationStep.title': ['fr'],
        'onboarding.profileStep.roles.marketing.label': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'pt'],
        'onboarding.profileStep.roles.hr.label': ['pl', 'ru', 'uk'],
        'onboarding.plugins.wizard.steps.configure.title': ['fr'],
        'onboarding.rosterStep.lanes.coordination': ['fr'],
        'onboarding.rosterStep.lanes.content': ['nl'],
    },
});
