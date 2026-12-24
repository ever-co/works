import { describe, expect, it } from 'vitest';
import type { FormFieldDefinition } from '@/lib/api/types-only';
import { UnreadableNumber } from '@/lib/utils/unreadable-number';
import { sentPluginConfig, unreadableFields } from './plugin-config';

const FIELDS: FormFieldDefinition[] = [
    { name: 'limited', type: 'boolean', label: 'Limited' },
    {
        name: 'budget',
        type: 'number',
        label: 'Budget',
        showIf: { field: 'limited', operator: 'eq', value: true },
    },
    { name: 'items', type: 'number', label: 'Items' },
];

describe('unreadableFields', () => {
    it('names the fields on the page', () => {
        const config = {
            limited: true,
            budget: new UnreadableNumber('abc'),
            items: new UnreadableNumber('1.5'),
        };
        expect(unreadableFields(FIELDS, config)).toEqual(['Budget', 'Items']);
    });

    it('leaves out a field that is not shown', () => {
        const config = { limited: false, budget: new UnreadableNumber('abc'), items: 5 };
        expect(unreadableFields(FIELDS, config)).toEqual([]);
    });
});

describe('sentPluginConfig', () => {
    it('sends every value that is set, a zero and an empty text too', () => {
        const config = { limited: false, items: 0, topic: '' };
        expect(sentPluginConfig(config)).toEqual(config);
    });

    it('sends neither an emptied number nor an unreadable one', () => {
        const config = { limited: false, budget: new UnreadableNumber('abc'), items: null };
        expect(sentPluginConfig(config)).toEqual({ limited: false });
    });

    it.each([{}, { items: null }])('sends nothing for %o', (config) => {
        expect(sentPluginConfig(config)).toBeUndefined();
    });
});
