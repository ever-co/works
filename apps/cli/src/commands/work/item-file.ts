import { readFileSync } from 'node:fs';
import type { SubmitItemDto } from '../../services/api.service';
import { CommandRefusal, refuseProblems } from '../../utils/script-command';
import { splitList } from './command-line-values';
import { checkValues, isList, ITEM_FIELDS, kindProblems, type ItemField } from './item-fields';

type Entry = Record<string, unknown>;

interface Read {
    value?: unknown;
    problem?: string;
}

function isText(value: unknown): value is string {
    return typeof value === 'string';
}

function isTextList(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(isText);
}

function isPosition(value: unknown): boolean {
    return Number.isInteger(value) && Number(value) >= 0;
}

/** What a file can say about an item beyond the questions. */
const OTHER_FIELDS: Record<string, { type: string; matches: (value: unknown) => boolean }> = {
    categories: { type: 'a list of texts', matches: isTextList },
    slug: { type: 'a text', matches: isText },
    markdown: { type: 'a text', matches: isText },
    featured: { type: 'true or false', matches: (value) => typeof value === 'boolean' },
    order: { type: 'a whole number from 0', matches: isPosition },
};

/** The values of a field, null when it holds something else. A list can be one text with commas. */
function toValues(field: ItemField, value: unknown): string[] | null {
    if (isText(value) && isList(field)) {
        return splitList(value);
    }
    if (isText(value)) {
        return [value.trim()];
    }
    if (isTextList(value) && isList(field)) {
        return value;
    }
    return null;
}

function readField(field: ItemField, entry: Entry): Read {
    const value = entry[field.key];
    const isLeftOut = value === undefined || value === null;
    const hasCategories = isTextList(entry.categories) && entry.categories.length > 0;
    const isNeeded = field.isRequired && !(field.key === 'category' && hasCategories);
    if (isLeftOut && !isNeeded) {
        // `null` goes to the API as it is: there it takes the old value away.
        return { value };
    }

    let values: string[] | null = [];
    if (!isLeftOut) {
        values = toValues(field, value);
    }
    if (!values) {
        return { problem: `${field.label} has the wrong type` };
    }
    const verdict = checkValues(field, values);
    if (verdict !== true) {
        return { problem: verdict };
    }
    if (isList(field)) {
        return { value: values };
    }
    return { value: values[0] };
}

function readOther(name: string, value: unknown): Read {
    const field = OTHER_FIELDS[name];
    if (!field) {
        return { problem: `There is no field "${name}"` };
    }
    if (!field.matches(value)) {
        return { problem: `${name} must be ${field.type}` };
    }
    return { value };
}

const FIELD_NAMES = new Set<string>(ITEM_FIELDS.map((field) => field.key));

function readEntry({ url, ...rest }: Entry): { item: Entry; problems: string[] } {
    const entry: Entry = { ...rest, source_url: rest.source_url ?? url };
    const item: Entry = {};
    const problems: string[] = [];

    const keep = (name: string, { value, problem }: Read) => {
        if (problem) {
            problems.push(problem);
        } else if (value !== undefined) {
            item[name] = value;
        }
    };
    ITEM_FIELDS.forEach((field) => keep(field.key, readField(field, entry)));
    Object.keys(entry)
        .filter((name) => !FIELD_NAMES.has(name))
        .forEach((name) => keep(name, readOther(name, entry[name])));
    return { item, problems };
}

function refuseFile(message: string): never {
    throw new CommandRefusal('invalid', `--file: ${message}`, { option: '--file' });
}

function parseFile(path: string): unknown {
    let text: string;
    try {
        text = readFileSync(path, 'utf8');
    } catch (error) {
        return refuseFile(`Cannot read the file: ${error.message}`);
    }
    try {
        // A file written on Windows can start with a byte order mark.
        return JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch (error) {
        return refuseFile(`The file is not valid JSON: ${error.message}`);
    }
}

function isEntry(value: unknown): value is Entry {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function labelOf(name: unknown, index: number): string {
    const label = `Item ${index + 1}`;
    if (isText(name)) {
        return `${label} (${name})`;
    }
    return label;
}

/** Every item of a JSON file. One wrong item stops all of them, before anything is sent. */
export function readItemFile(path: string): SubmitItemDto[] {
    const entries = parseFile(path);
    const isUsable = Array.isArray(entries) && entries.length > 0 && entries.every(isEntry);
    if (!isUsable) {
        return refuseFile('The file must hold a JSON list with at least one item');
    }

    const read = entries.map(readEntry);
    const problems = read.flatMap(({ item, problems }, index) => {
        const label = labelOf(item.name, index);
        return problems.map((problem) => ({ option: '--file', message: `${label}: ${problem}` }));
    });
    refuseProblems(problems);
    return read.map(({ item }) => item as unknown as SubmitItemDto);
}

/** The items of a file against the Work they are for, once it is known. */
export function refuseItemsOfAnotherKind(items: SubmitItemDto[], kind: string | undefined): void {
    const problems = items.flatMap((item, index) =>
        kindProblems(item, kind).map(({ message }) => ({
            option: '--file',
            message: `${labelOf(item.name, index)}: ${message}`,
        })),
    );
    refuseProblems(problems);
}
