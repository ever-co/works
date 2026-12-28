import { readTriggerFields } from './composio-trigger-fields';

describe('the settings of an event of a Composio toolkit', () => {
    it('names each kind of field, the required ones first', () => {
        const fields = readTriggerFields({
            type: 'object',
            required: ['channel_id'],
            properties: {
                interval: {
                    type: 'number',
                    title: 'Interval',
                    description: 'Minutes between two looks',
                    default: 1,
                },
                labelIds: { type: 'array', items: { type: 'string' }, default: ['INBOX'] },
                state: { type: 'string', enum: ['open', 'closed'] },
                includeSpam: { type: 'boolean', default: false },
                limit: { type: 'integer' },
                channel_id: { type: 'string', title: 'Channel' },
            },
        });

        expect(fields).toEqual([
            { name: 'channel_id', label: 'Channel', kind: 'text', required: true },
            {
                name: 'interval',
                label: 'Interval',
                description: 'Minutes between two looks',
                kind: 'number',
                required: false,
                defaultValue: 1,
            },
            {
                name: 'labelIds',
                label: 'labelIds',
                kind: 'list',
                required: false,
                defaultValue: ['INBOX'],
            },
            {
                name: 'state',
                label: 'state',
                kind: 'choice',
                required: false,
                choices: ['open', 'closed'],
            },
            {
                name: 'includeSpam',
                label: 'includeSpam',
                kind: 'boolean',
                required: false,
                defaultValue: false,
            },
            { name: 'limit', label: 'limit', kind: 'integer', required: false },
        ]);
    });

    it('reads a value that may also be empty by its other form', () => {
        const fields = readTriggerFields({
            properties: {
                query: {
                    title: 'Query',
                    anyOf: [{ type: 'string' }, { type: 'null' }],
                    default: null,
                },
                count: { type: ['integer', 'null'] },
            },
        });

        expect(fields).toEqual([
            { name: 'query', label: 'Query', kind: 'text', required: false },
            { name: 'count', label: 'count', kind: 'integer', required: false },
        ]);
    });

    it('leaves no setting and no value out', () => {
        const zones = Array.from({ length: 400 }, (_value, nr) => `Zone/${nr}`);
        const switches = Array.from({ length: 60 }, (_value, nr) => [
            `switch_${nr}`,
            { type: 'boolean' },
        ]);

        const fields = readTriggerFields({
            properties: { zone: { type: 'string', enum: zones }, ...Object.fromEntries(switches) },
        });

        expect(fields).toHaveLength(61);
        expect(fields[0]).toEqual({ name: 'zone', label: 'zone', kind: 'text', required: false });
    });

    it('asks for JSON when the shape has no field of its own', () => {
        const fields = readTriggerFields({
            properties: {
                filter: { type: 'object', properties: {} },
                rows: { type: 'array', items: { type: 'object' } },
                odd: 'not a schema',
            },
        });

        expect(fields.map((field) => field.kind)).toEqual(['json', 'json', 'json']);
    });

    it.each([[undefined], [null], ['text'], [{}], [{ properties: [] }]])(
        'has no fields for %p',
        (config) => {
            expect(readTriggerFields(config)).toEqual([]);
        },
    );
});
