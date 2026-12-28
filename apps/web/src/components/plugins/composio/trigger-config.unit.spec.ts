import { describe, expect, it } from 'vitest';
import type { ComposioTriggerField } from '@/lib/api/plugins-capabilities/composio-triggers';
import { UnreadableNumber } from '@/lib/utils/unreadable-number';
import { buildTriggerConfig } from './trigger-config';

function field(over: Partial<ComposioTriggerField> & { name: string }): ComposioTriggerField {
    return { label: over.name, kind: 'text', required: false, ...over };
}

describe('the settings of a Composio trigger', () => {
    it('sends each value in the shape its field asks for', () => {
        const fields = [
            field({ name: 'channel', required: true }),
            field({ name: 'interval', kind: 'number' }),
            field({ name: 'spam', kind: 'boolean' }),
            field({ name: 'size', kind: 'choice', choices: [10, 20] }),
            field({ name: 'labels', kind: 'list' }),
            field({ name: 'filter', kind: 'json' }),
        ];

        const answer = buildTriggerConfig(fields, {
            channel: ' C123 ',
            interval: 5,
            spam: false,
            size: '20',
            labels: 'INBOX\n\n STARRED ',
            filter: '{"from": "marie@example.com"}',
        });

        expect(answer).toEqual({
            config: {
                channel: 'C123',
                interval: 5,
                spam: false,
                size: 20,
                labels: ['INBOX', 'STARRED'],
                filter: { from: 'marie@example.com' },
            },
            problems: {},
        });
    });

    it('leaves out what the person left alone, unless the event needs it', () => {
        const fields = [
            field({ name: 'user', required: true, defaultValue: 'me' }),
            field({ name: 'archived', kind: 'boolean', required: true }),
            field({ name: 'interval', kind: 'integer', defaultValue: 1 }),
            field({ name: 'query' }),
        ];

        const answer = buildTriggerConfig(fields, { interval: null, query: '  ' });

        expect(answer).toEqual({ config: { user: 'me', archived: false }, problems: {} });
    });

    it('names the fields that cannot be sent as they are', () => {
        const fields = [
            field({ name: 'channel', required: true }),
            field({ name: 'interval', kind: 'number' }),
            field({ name: 'filter', kind: 'json' }),
        ];

        const answer = buildTriggerConfig(fields, {
            interval: new UnreadableNumber('five'),
            filter: '{from',
        });

        expect(answer.config).toEqual({});
        expect(answer.problems).toEqual({
            channel: 'missing',
            interval: 'notANumber',
            filter: 'notJson',
        });
    });
});
