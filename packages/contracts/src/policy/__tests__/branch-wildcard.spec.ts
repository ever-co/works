import { describe, expect, it } from 'vitest';
import { branchWildcardMatches } from '../branch-wildcard.js';

/** The same entry read as a regular expression: `.*` for each star, everything else literal. */
function expressionOf(entry: string): RegExp {
	const literals = entry.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
	return new RegExp(`^${literals.join('.*')}$`);
}

/** Every text of up to `length` characters over `letters`. */
function textsOf(letters: readonly string[], length: number): string[] {
	const texts = [''];
	let longest = [''];
	for (let size = 1; size <= length; size += 1) {
		longest = longest.flatMap((text) => letters.map((letter) => text + letter));
		texts.push(...longest);
	}
	return texts;
}

describe('branchWildcardMatches', () => {
	it('answers for every short entry and branch as the regular expression does', () => {
		const branches = textsOf(['a', 'B', '/', '.'], 5);
		const entries = textsOf(['a', 'B', '/', '.', '*'], 4);
		const different = entries.flatMap((entry) => {
			const expression = expressionOf(entry);
			return branches
				.filter((branch) => branchWildcardMatches(entry, branch) !== expression.test(branch))
				.map((branch) => `${entry} on ${branch}`);
		});
		expect(different).toEqual([]);
	});
});
