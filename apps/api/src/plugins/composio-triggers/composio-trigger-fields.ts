import type { ComposioTriggerFieldDto, ComposioTriggerFieldKind } from './dto/composio-trigger.dto';

/**
 * Every event of the catalog describes its own settings as a JSON Schema. The screen gets a flat
 * list of the kinds of fields it can draw instead, so that nothing else of a foreign schema
 * reaches it.
 */

type Schema = Record<string, unknown>;
type FieldValue = string | number | boolean | string[];

/** A longer list is typed instead of chosen, so that no value of it is out of reach. */
const MAX_CHOICES = 200;
const MAX_TEXT_CHARS = 500;

function isSchema(value: unknown): value is Schema {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readText(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    if (trimmed === '') return undefined;
    return trimmed.slice(0, MAX_TEXT_CHARS);
}

function isNullOnly(schema: Schema): boolean {
    return schema.type === 'null';
}

/** `string | null` is written as `anyOf`. The outer schema keeps the title and the description. */
function withoutNull(schema: Schema): Schema {
    const branches = schema.anyOf ?? schema.oneOf;
    if (!Array.isArray(branches)) return schema;
    const candidates = branches.filter(isSchema).filter((branch) => !isNullOnly(branch));
    if (candidates.length !== 1) return schema;
    return { ...candidates[0], ...schema };
}

function typeOf(schema: Schema): string | undefined {
    if (typeof schema.type === 'string') return schema.type;
    if (!Array.isArray(schema.type)) return undefined;
    const types = schema.type.filter((type) => type !== 'null');
    if (types.length !== 1) return undefined;
    return String(types[0]);
}

function isChoice(value: unknown): value is string | number {
    return typeof value === 'string' || typeof value === 'number';
}

function choicesOf(schema: Schema): Array<string | number> {
    if (!Array.isArray(schema.enum)) return [];
    const choices = schema.enum.filter(isChoice);
    if (choices.length > MAX_CHOICES) return [];
    return choices;
}

function isListOfTexts(schema: Schema): boolean {
    if (!isSchema(schema.items)) return true;
    return typeOf(withoutNull(schema.items)) === 'string';
}

function kindOf(schema: Schema): ComposioTriggerFieldKind {
    if (choicesOf(schema).length > 0) return 'choice';
    const type = typeOf(schema);
    if (type === 'string') return 'text';
    if (type === 'integer') return 'integer';
    if (type === 'number') return 'number';
    if (type === 'boolean') return 'boolean';
    if (type === 'array' && isListOfTexts(schema)) return 'list';
    return 'json';
}

function isFieldValue(value: unknown): value is FieldValue {
    if (Array.isArray(value)) return value.every((item) => typeof item === 'string');
    return isChoice(value) || typeof value === 'boolean';
}

function readField(name: string, property: unknown, required: boolean): ComposioTriggerFieldDto {
    const schema = withoutNull(isSchema(property) ? property : {});
    const kind = kindOf(schema);
    const field: ComposioTriggerFieldDto = {
        name,
        label: readText(schema.title) ?? name,
        kind,
        required,
    };
    const description = readText(schema.description);
    if (description) field.description = description;
    if (kind === 'choice') field.choices = choicesOf(schema);
    if (isFieldValue(schema.default)) field.defaultValue = schema.default;
    return field;
}

/** The settings of one event, the required ones first. */
export function readTriggerFields(config: unknown): ComposioTriggerFieldDto[] {
    if (!isSchema(config) || !isSchema(config.properties)) return [];
    const required = new Set(Array.isArray(config.required) ? config.required : []);
    const fields = Object.entries(config.properties).map(([name, property]) =>
        readField(name, property, required.has(name)),
    );
    const first = fields.filter((field) => field.required);
    const rest = fields.filter((field) => !field.required);
    return [...first, ...rest];
}
