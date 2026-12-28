import { slugifyText } from './slug.js';

/** A text without capitals, outer spaces and double spaces. */
export function comparableText(value: string | undefined): string {
	return String(value ?? '')
		.trim()
		.replace(/\s+/g, ' ')
		.toLowerCase();
}

/** Signs, accents typed on their own, and the letters that stand for an apostrophe. */
const SIGNS = /[\p{So}\p{Sk}\u02B9-\u02BF]/gu;

/** One way of writing for the forms Unicode has of a letter or a digit, without Latin accents. */
function inOneForm(text: string): string {
	return text
		.normalize('NFKD')
		.replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
		.normalize('NFKC')
		.toLowerCase();
}

/**
 * A name without what is often written in two ways: "Next.js" and "NextJS", "Acme, Inc." and
 * "Acme Inc", "Café" and "Cafe", "Отчёт" and "Отчет", a wide "ＡＩ" and "AI". `+` and `#` stay,
 * because "C", "C++" and "C#" are different, and so do "²" and "½": "10²" is not "102".
 */
export function plainName(name: string | undefined): string {
	return comparableText(name)
		.replace(SIGNS, '')
		.replace(/\P{No}+/gu, inOneForm)
		.replace(/ё/g, 'е')
		.replace(/(?<!\d)\.|\.(?!\d)/g, '')
		.replace(/[^\p{L}\p{M}\p{N}+#.]/gu, '');
}

/** Whether two names are one, whatever their capitals, spaces and signs. */
export function isSameName(one: string, other: string): boolean {
	const name = plainName(one);
	if (name === '') {
		return comparableText(one) === comparableText(other);
	}
	return name === plainName(other);
}

/**
 * Whether two names name one entry, whatever their capitals, spaces and signs. "Data Bot" and
 * "DataBot" have always been two, because their slugs differ.
 */
export function isSameEntryName(one: string, other: string): boolean {
	return slugifyText(one) === slugifyText(other) && isSameName(one, other);
}

/** One key for all the names that {@link isSameEntryName} takes as one. */
export function entryNameKey(name: string): string {
	const comparableName = plainName(name) || comparableText(name);
	return `${slugifyText(name)}|${comparableName}`;
}
