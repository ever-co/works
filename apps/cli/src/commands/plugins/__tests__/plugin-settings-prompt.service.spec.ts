import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginSettingsSchema } from '@ever-works/plugin/api';

vi.mock('../../../services/api.service', () => ({ getApiService: vi.fn() }));

import { PluginSettingsPromptService } from '../plugin-settings-prompt.service';

interface Choice {
    name: string;
    value: string;
}

/** Records each select prompt and answers the value the test picks. */
class RecordingPromptService extends PluginSettingsPromptService {
    readonly selects: Choice[][] = [];
    private readonly answer: string;

    constructor(answer: string) {
        super();
        this.answer = answer;
    }

    protected override promptSelect<T extends string>(
        _message: string,
        choices: { name: string; value: T }[],
    ): Promise<T> {
        this.selects.push(choices);
        return Promise.resolve(this.answer as T);
    }
}

const LABELED: PluginSettingsSchema = {
    type: 'object',
    properties: {
        authMode: {
            type: 'string',
            title: 'Billing Mode',
            scope: 'user',
            enum: ['subscription', 'api-key'],
            oneOf: [
                { type: 'string', const: 'subscription', title: 'Plan subscription' },
                { type: 'string', const: 'api-key', title: 'Provider API key' },
            ],
        },
    },
};

const UNLABELED: PluginSettingsSchema = {
    type: 'object',
    properties: {
        authMode: {
            type: 'string',
            title: 'Billing Mode',
            scope: 'user',
            enum: ['subscription', 'api-key'],
        },
    },
};

let log: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
    log.mockRestore();
});

function printed(): string {
    return log.mock.calls.map((call) => call.join(' ')).join('\n');
}

describe('PluginSettingsPromptService choices', () => {
    it('names each choice by its label and saves the raw value', async () => {
        const service = new RecordingPromptService('api-key');

        const result = await service.promptSettings({
            pluginId: 'billing-plugin',
            schema: LABELED,
            scope: 'user',
            scopes: ['user'],
        });

        expect(service.selects[0].map((choice) => choice.value)).toEqual([
            'subscription',
            'api-key',
        ]);
        expect(service.selects[0][0].name).toContain('Plan subscription');
        expect(service.selects[0][0].name).toContain('(subscription)');
        expect(service.selects[0][1].name).toContain('Provider API key');
        expect(result?.settings).toEqual({ authMode: 'api-key' });
    });

    it('keeps the raw values when the schema gives no labels', async () => {
        const service = new RecordingPromptService('subscription');

        const result = await service.promptSettings({
            pluginId: 'billing-plugin',
            schema: UNLABELED,
            scope: 'user',
            scopes: ['user'],
        });

        expect(service.selects[0]).toEqual([
            { name: 'subscription', value: 'subscription' },
            { name: 'api-key', value: 'api-key' },
        ]);
        expect(result?.settings).toEqual({ authMode: 'subscription' });
    });

    it('names an inherited choice by its label', async () => {
        const service = new RecordingPromptService('api-key');

        await service.promptSettings({
            pluginId: 'billing-plugin',
            schema: LABELED,
            scope: 'work',
            scopes: ['user'],
            fallbackSettings: { authMode: 'subscription' },
        });

        expect(printed()).toContain('Inherited: Plan subscription');
    });
});
