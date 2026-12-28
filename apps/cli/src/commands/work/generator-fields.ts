import { validateEmail, validateNumberText, validateUrl } from '@ever-works/cli-shared';
import type { FormFieldCondition } from '@ever-works/contracts';
import type { FormFieldDefinition } from '../../services/api.service';
import type { OptionProblem } from '../../utils/script-command';
import { splitList, type NamedText } from './command-line-values';

/** The rules of the form a pipeline adds to a generation, for its questions and for `--field`. */
export type FieldValues = Record<string, unknown>;

/** The same field can come from several plugins. The first one counts, as in the web form. */
export function uniqueFields(fields: readonly FormFieldDefinition[]): FormFieldDefinition[] {
    const byName = new Map<string, FormFieldDefinition>();
    for (const field of fields) {
        if (!byName.has(field.name)) {
            byName.set(field.name, field);
        }
    }
    return [...byName.values()];
}

function conditionHolds(condition: FormFieldCondition, values: FieldValues): boolean {
    const fieldValue = values[condition.field];

    const op = condition.operator as string;
    switch (op) {
        case 'eq':
            return fieldValue === condition.value;
        case 'neq':
        case 'ne':
            return fieldValue !== condition.value;
        case 'gt':
            return typeof fieldValue === 'number' && fieldValue > (condition.value as number);
        case 'gte':
            return typeof fieldValue === 'number' && fieldValue >= (condition.value as number);
        case 'lt':
            return typeof fieldValue === 'number' && fieldValue < (condition.value as number);
        case 'lte':
            return typeof fieldValue === 'number' && fieldValue <= (condition.value as number);
        case 'contains':
            if (Array.isArray(fieldValue)) {
                return fieldValue.includes(condition.value);
            }
            return String(fieldValue).includes(String(condition.value));
        case 'not_contains':
            if (Array.isArray(fieldValue)) {
                return !fieldValue.includes(condition.value);
            }
            return !String(fieldValue).includes(String(condition.value));
        case 'in':
            return Array.isArray(condition.value) && condition.value.includes(fieldValue);
        default:
            return true;
    }
}

type Conditions = FormFieldCondition | readonly FormFieldCondition[];

function conditionsHold(conditions: Conditions, values: FieldValues): boolean {
    const all = [conditions].flat() as FormFieldCondition[];
    return all.every((condition) => conditionHolds(condition, values));
}

export function isShown(field: FormFieldDefinition, values: FieldValues): boolean {
    return !field.showIf || conditionsHold(field.showIf, values);
}

export function isRequired(field: FormFieldDefinition, values: FieldValues): boolean {
    if (field.validation?.required) {
        return true;
    }
    if (!field.requiredIf) {
        return false;
    }
    return conditionsHold(field.requiredIf, values);
}

/** Nobody is asked for it and nobody can give it: the plugin decides. */
export function isFixed(field: FormFieldDefinition): boolean {
    return field.type === 'hidden' || Boolean(field.disabled) || Boolean(field.readOnly);
}

const YES = ['true', 'yes', 'y', '1'];
const NO = ['false', 'no', 'n', '0'];

function checkOptions(field: FormFieldDefinition, chosen: string[]): string | true {
    const known = (field.options ?? []).map((option) => String(option.value));
    const unknown = chosen.filter((value) => !known.includes(value));
    if (unknown.length === 0) {
        return true;
    }
    return `"${unknown.join(', ')}" is not a choice. Use one of: ${known.join(', ')}`;
}

/** Whether a text is an answer to the question of this field. */
export function checkFieldText(field: FormFieldDefinition, text: string): string | true {
    switch (field.type) {
        case 'url':
            return validateUrl(text).error ?? true;
        case 'email':
            return validateEmail(text).error ?? true;
        case 'number':
        case 'range':
            return validateNumberText(text, field.validation?.min, field.validation?.max);
        case 'boolean': {
            const isAnswer = [...YES, ...NO].includes(text.toLowerCase());
            return isAnswer || 'Use true or false';
        }
        case 'select':
            return checkOptions(field, [text]);
        case 'multiselect':
            return checkOptions(field, splitList(text));
        default:
            return true;
    }
}

/** The value the form sends for a text that passed {@link checkFieldText}. */
export function readFieldText(field: FormFieldDefinition, text: string): unknown {
    switch (field.type) {
        case 'number':
        case 'range':
            return parseFloat(text);
        case 'boolean':
            return YES.includes(text.toLowerCase());
        case 'multiselect':
        case 'tags':
            return splitList(text);
        default:
            return text;
    }
}

/** The fields named with `--field`, as the form sends them. */
export function readGivenFields(
    fields: FormFieldDefinition[],
    given: NamedText[],
): { values: FieldValues; problems: OptionProblem[] } {
    const open = fields.filter((field) => !isFixed(field));
    const values: FieldValues = {};
    const problems: OptionProblem[] = [];

    for (const { name, text } of given) {
        const field = open.find((candidate) => candidate.name === name);
        if (!field) {
            const known = open.map((candidate) => candidate.name).join(', ') || 'no field at all';
            const message = `The form of this pipeline has no field "${name}". It has: ${known}`;
            problems.push({ option: '--field', message });
            continue;
        }
        const isEmpty = text === '';
        const verdict = isEmpty || checkFieldText(field, text);
        if (verdict !== true) {
            problems.push({ option: `--field ${name}`, message: verdict });
            continue;
        }
        if (isEmpty) {
            values[name] = emptyValue(field);
        } else {
            values[name] = readFieldText(field, text);
        }
    }
    return { values, problems };
}

/** What `--field name=` sends: nothing, instead of the value of the last generation. */
function emptyValue(field: FormFieldDefinition): unknown {
    const isList = field.type === 'tags' || field.type === 'multiselect';
    if (isList) {
        return [];
    }
    return undefined;
}

/** What the form sends when nobody is asked: what was given, then what each question suggests. */
export function fillFields(
    fields: FormFieldDefinition[],
    defaults: FieldValues,
    given: FieldValues,
): FieldValues {
    if (fields.length === 0) {
        return {};
    }
    const values: FieldValues = { ...defaults };
    for (const field of fields) {
        values[field.name] = defaults[field.name] ?? field.defaultValue;
    }
    Object.assign(values, given);

    const hidden = fields.filter((field) => !(field.name in given) && !isShown(field, values));
    for (const field of hidden) {
        if (field.defaultValue !== undefined) {
            values[field.name] = field.defaultValue;
        }
    }
    return values;
}

function isBlank(value: unknown): boolean {
    if (value === undefined || value === null) {
        return true;
    }
    if (Array.isArray(value)) {
        return value.length === 0;
    }
    return typeof value === 'string' && value.trim() === '';
}

/** The required fields without a value. */
export function findMissingFields(
    fields: FormFieldDefinition[],
    values: FieldValues,
): OptionProblem[] {
    return fields
        .filter((field) => !isFixed(field) && isShown(field, values) && isRequired(field, values))
        .filter((field) => isBlank(values[field.name]))
        .map((field) => ({
            option: `--field ${field.name}=<value>`,
            message: `${field.label} is required`,
        }));
}
