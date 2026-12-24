import { describe, expect, it } from 'vitest';
import { localeNames, rawText } from './locale-messages';

interface ScopeStep {
    dialog: string;
    option: string;
    hints: string[];
}

const SCOPE_STEPS: ScopeStep[] = [
    {
        dialog: 'new Agent',
        option: 'dashboard.agentsPage.card.scopeTenant',
        hints: [
            'dashboard.agentsPage.newDialog.pickParentHint',
            'dashboard.agentsPage.newDialog.nextDisabledReason',
        ],
    },
    {
        dialog: 'new Skill',
        option: 'dashboard.skillsPage.newPage.scopeTenantLabel',
        hints: ['dashboard.skillsPage.newPage.pickParentHint'],
    },
];

describe.each(SCOPE_STEPS)('the hints of the $dialog dialog', ({ option, hints }) => {
    it.each(localeNames())(
        'name the workspace option as it reads on the screen in %s',
        (locale) => {
            const label = rawText(locale, option).toLowerCase();
            for (const hint of hints) {
                const text = rawText(locale, hint).toLowerCase();
                expect(text, hint).toContain(label);
            }
        },
    );
});
