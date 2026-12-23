import { describeAreaStrings } from './area-strings';

/** Pages for the operator of an installation. */
describeAreaStrings({
    name: 'Platform usage',
    root: 'dashboard.adminUsage',
    sameInEveryLocale: ['periodLabel', 'columnWork'],
    sameAsEnglishIn: {
        columnEmail: ['id', 'it', 'vi'],
    },
    notRendered: ['loadFailed'],
    leafCount: 10,
});

describeAreaStrings({
    name: 'Tenant runtime allow-list',
    root: 'dashboard.adminTenantRuntimeAllowlist',
    leafCount: 16,
});
