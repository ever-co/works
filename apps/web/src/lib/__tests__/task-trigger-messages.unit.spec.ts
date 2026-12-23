import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { describeAreaStrings } from './area-strings';
import { localeMessages, localeNames } from './locale-messages';

describeAreaStrings({
    name: 'Task triggers',
    root: 'dashboard.taskTriggers',
    sameAsEnglishIn: {
        'tabs.tasks': ['vi'],
        'tabs.triggers': ['nl'],
        'columns.name': ['de'],
        'columns.mode': ['fr', 'id'],
        'columns.target': ['id'],
        'mode.task': ['it', 'vi'],
        'mode.template': ['id'],
        'form.name': ['de'],
        'form.description': ['fr'],
        'form.taskTitlePlaceholder': ['de', 'it', 'nl'],
        'form.mode': ['fr', 'id'],
        'reveal.url': ['ja', 'zh'],
        'detail.title': ['de', 'it', 'nl'],
        'detail.webhookTitle': [
            'de',
            'es',
            'fr',
            'he',
            'id',
            'it',
            'ja',
            'nl',
            'pl',
            'pt',
            'tr',
            'vi',
            'zh',
        ],
        'detail.webhookUrl': ['ja', 'zh'],
        'detail.fireOrigin.webhook': [
            'de',
            'es',
            'fr',
            'he',
            'id',
            'it',
            'ja',
            'nl',
            'pl',
            'pt',
            'tr',
            'vi',
            'zh',
        ],
        'detail.fireOrigin.manual': ['es', 'id', 'pt'],
        'detail.fireOrigin.test': ['de', 'fr', 'it', 'nl', 'pl', 'tr'],
    },
    leftOut: ['form.taskTitlePlaceholder', 'form.templateHint', 'form.agentPromptHint'],
    leafCount: 122,
});

/** Parts such as `{{trigger.name}}` are shown to the person as they are, so the calls pass no values. */
const LITERAL_PARTS = {
    'form.taskTitlePlaceholder': ['{name}'],
    'form.templateHint': [
        '{{trigger.name}}',
        '{{event.kind}}',
        '{{event.title}}',
        '{{event.payload.<key>}}',
    ],
    'form.agentPromptHint': ['<webhook_body>'],
} as const;

type LiteralKey = keyof typeof LITERAL_PARTS;

describe('Task trigger texts with literal parts', () => {
    const english = createTranslator({
        locale: 'en',
        messages: localeMessages('en'),
        namespace: 'dashboard.taskTriggers',
    });

    it.each(localeNames())('shows them unchanged in %s', (locale) => {
        const errors: string[] = [];
        const t = createTranslator({
            locale,
            messages: localeMessages(locale),
            namespace: 'dashboard.taskTriggers',
            onError: (error) => errors.push(error.message),
        });

        for (const key of Object.keys(LITERAL_PARTS) as LiteralKey[]) {
            const shown = t(key);
            for (const part of LITERAL_PARTS[key]) {
                expect(shown, key).toContain(part);
                expect(shown, key).not.toContain(`'${part}'`);
            }
        }
        expect(errors).toEqual([]);

        if (locale !== 'en') {
            expect(t('form.templateHint')).not.toBe(english('form.templateHint'));
            expect(t('form.agentPromptHint')).not.toBe(english('form.agentPromptHint'));
        }
    });
});
