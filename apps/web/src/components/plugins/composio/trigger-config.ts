import type { ComposioTriggerField } from '@/lib/api/plugins-capabilities/composio-triggers';
import { UnreadableNumber } from '@/lib/utils/unreadable-number';

/** What the person typed so far, by the name of the field. */
export type TriggerDraft = Record<string, unknown>;

export type TriggerFieldProblem = 'missing' | 'notANumber' | 'notJson';

export interface TriggerConfig {
    config: Record<string, unknown>;
    problems: Record<string, TriggerFieldProblem>;
}

type ReadField =
    | { kind: 'empty' }
    | { kind: 'value'; value: unknown }
    | { kind: 'problem'; problem: TriggerFieldProblem };

const EMPTY: ReadField = { kind: 'empty' };

function textOf(typed: unknown): string {
    if (typeof typed !== 'string') return '';
    return typed.trim();
}

function readNumber(typed: unknown): ReadField {
    if (typed instanceof UnreadableNumber) return { kind: 'problem', problem: 'notANumber' };
    if (typeof typed !== 'number') return EMPTY;
    return { kind: 'value', value: typed };
}

function readChoice(field: ComposioTriggerField, typed: unknown): ReadField {
    const choice = field.choices?.find((candidate) => String(candidate) === typed);
    if (choice === undefined) return EMPTY;
    return { kind: 'value', value: choice };
}

function readList(typed: unknown): ReadField {
    const lines = textOf(typed).split('\n');
    const items = lines.map((line) => line.trim()).filter((line) => line !== '');
    if (items.length === 0) return EMPTY;
    return { kind: 'value', value: items };
}

function readJson(typed: unknown): ReadField {
    const text = textOf(typed);
    if (text === '') return EMPTY;
    try {
        return { kind: 'value', value: JSON.parse(text) };
    } catch {
        return { kind: 'problem', problem: 'notJson' };
    }
}

function readField(field: ComposioTriggerField, typed: unknown): ReadField {
    switch (field.kind) {
        case 'integer':
        case 'number':
            return readNumber(typed);
        case 'boolean':
            if (typeof typed !== 'boolean') return EMPTY;
            return { kind: 'value', value: typed };
        case 'choice':
            return readChoice(field, typed);
        case 'list':
            return readList(typed);
        case 'json':
            return readJson(typed);
        case 'text': {
            const text = textOf(typed);
            if (text === '') return EMPTY;
            return { kind: 'value', value: text };
        }
    }
}

/** What a required field sends while the person left it as it was shown. */
function valueShown(field: ComposioTriggerField): unknown {
    if (field.defaultValue !== undefined) return field.defaultValue;
    if (field.kind === 'boolean') return false;
    return undefined;
}

/**
 * The settings of a trigger the way Composio takes them. A field the person left alone is left out
 * when it is optional, so that Composio's own value stays in force.
 */
export function buildTriggerConfig(
    fields: readonly ComposioTriggerField[],
    draft: TriggerDraft,
): TriggerConfig {
    const result: TriggerConfig = { config: {}, problems: {} };
    for (const field of fields) {
        const read = readField(field, draft[field.name]);
        if (read.kind === 'value') {
            result.config[field.name] = read.value;
            continue;
        }
        if (read.kind === 'problem') {
            result.problems[field.name] = read.problem;
            continue;
        }
        if (!field.required) continue;
        const shown = valueShown(field);
        if (shown === undefined) result.problems[field.name] = 'missing';
        else result.config[field.name] = shown;
    }
    return result;
}
