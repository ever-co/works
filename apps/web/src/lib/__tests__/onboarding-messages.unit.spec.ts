import { describeAreaStrings } from './area-strings';

/**
 * The onboarding steps for the chat apps, the role and team size, the first team of agents and its setup
 * were in English on translated pages.
 */
describeAreaStrings({
    name: 'Onboarding',
    root: 'onboarding',
    sameInEveryLocale: ['communicationStep.slack.name', 'communicationStep.discord.name'],
    sameAsEnglishIn: {
        'communicationStep.title': ['fr'],
        'profileStep.roles.marketing.label': ['de', 'es', 'fr', 'it', 'nl', 'pl', 'pt'],
        'profileStep.roles.hr.label': ['pl', 'ru', 'uk'],
        'plugins.wizard.steps.configure.title': ['fr'],
        'rosterStep.lanes.coordination': ['fr'],
        'rosterStep.lanes.content': ['nl'],
    },
    notRendered: [
        'rosterStep.skip',
        'rosterStep.noRolesAction',
        'rosterStep.copyNote',
        'provisioning.continue',
        'provisioning.seePlans',
        'provisioning.finishLater',
        'provisioning.inFlight',
        'provisioning.skillWarning',
        'introduction.openAgents',
    ],
    // The setup wizard, checked by `setup-wizard-messages`.
    leftOut: ['setup'],
});
