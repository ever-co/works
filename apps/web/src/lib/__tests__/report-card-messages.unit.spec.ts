import { describeAreaStrings } from './area-strings';

describeAreaStrings({
    name: 'the report cards of the chat',
    root: 'dashboard.aiChat.reports',
    sameInEveryLocale: ['what.works', 'title'],
    sameAsEnglishIn: {
        'what.webhooks': ['de', 'es', 'fr', 'he', 'nl', 'pt'],
        'what.plugins': ['de', 'fr', 'pt'],
        'what.deployments': ['nl'],
        'what.ideas': ['es'],
        'what.agents': ['fr'],
        'what.missions': ['fr'],
        'what.notifications': ['fr'],
        'what.conversations': ['fr'],
        'what.items': ['nl'],
        'labels.tags': ['de', 'nl', 'pt'],
        'labels.items': ['nl'],
        'values.info': ['de', 'fr', 'id', 'nl'],
        'values.false': ['es', 'it'],
        'values.error': ['es'],
        'values.system': ['de', 'pl'],
        'domainTypes.software': ['de', 'es', 'it', 'nl', 'pt'],
        'domainTypes.general': ['es'],
        'domainTypes.services': ['fr'],
        grouped: ['nl'],
        items: ['nl'],
    },
    numericValues: { count: 3 },
    requirePluralForms: true,
    leafCount: 123,
});

describeAreaStrings({
    name: 'the canvas of the chat',
    root: 'dashboard.aiChat.canvas',
    sameAsEnglishIn: {
        region: ['de', 'it', 'nl', 'pt', 'vi'],
        no: ['es', 'it'],
        image: ['fr'],
    },
    numericValues: { number: 2 },
    leafCount: 36,
});
