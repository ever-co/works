import type { JsonSchema } from './json-schema.types.js';

/**
 * One choice of a string setting: the value that is stored and the label the
 * settings form shows for it.
 */
export interface SettingChoice<T extends string = string> {
	readonly value: T;
	readonly label: string;
}

/**
 * Schema keywords for a string setting whose choices carry labels.
 *
 * `enum` keeps the stored values, which validation, the CLI and the MCP tools
 * read. `oneOf` gives each value a `title`, which the settings form shows in
 * its dropdown. Both come from the same list, so a value can never be allowed
 * by one keyword and refused by the other.
 */
export function labeledChoices<T extends string>(
	choices: readonly SettingChoice<T>[]
): Required<Pick<JsonSchema, 'enum' | 'oneOf'>> {
	const values = choices.map((choice) => choice.value);
	const branches = choices.map((choice) => ({ const: choice.value, title: choice.label }));
	return { enum: values, oneOf: branches };
}
