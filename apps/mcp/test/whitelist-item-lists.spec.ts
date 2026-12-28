import { describe, expect, it } from 'vitest';
import { isHeldBack } from '../src/openapi-tools/privileged-tools.js';
import { WHITELIST } from '../src/openapi-tools/whitelist.js';

/**
 * The tools for the three lists a Work sorts its items by. Route source: the "Taxonomy CRUD
 * Endpoints" of `apps/api/src/works/works.controller.ts`.
 */
const LISTS = [
	{ entry: 'category', list: 'categories', id: 'categoryId' },
	{ entry: 'tag', list: 'tags', id: 'tagId' },
	{ entry: 'collection', list: 'collections', id: 'collectionId' }
];

function toolNamed(toolName: string) {
	const tools = WHITELIST.filter((tool) => tool.toolName === toolName);
	expect(tools, toolName).toHaveLength(1);
	return tools[0];
}

describe.each(LISTS)('the $list of a Work', ({ entry, list, id }) => {
	it('can be added to, changed and shortened through the routes of the API', () => {
		const path = `/api/works/{id}/${list}`;
		expect(toolNamed(`create_${entry}`)).toMatchObject({ method: 'POST', path });
		expect(toolNamed(`update_${entry}`)).toMatchObject({ method: 'PUT', path: `${path}/{${id}}` });
		expect(toolNamed(`delete_${entry}`)).toMatchObject({ method: 'DELETE', path: `${path}/{${id}}` });
	});

	it('marks only the delete as destructive, and holds it back until the operator turns it on', () => {
		expect(toolNamed(`delete_${entry}`).annotations).toEqual({ destructiveHint: true });
		expect(isHeldBack(`delete_${entry}`, false)).toBe(true);
		expect(isHeldBack(`delete_${entry}`, true)).toBe(false);

		for (const toolName of [`create_${entry}`, `update_${entry}`]) {
			expect(toolNamed(toolName).annotations).toBeUndefined();
			expect(isHeldBack(toolName, false)).toBe(false);
		}
	});

	it('says what happens to the items', () => {
		for (const action of ['create', 'update', 'delete']) {
			expect(toolNamed(`${action}_${entry}`).description).toMatch(/\bitems?\b/);
		}
		expect(toolNamed(`delete_${entry}`).description).toContain('The items stay');
		expect(toolNamed(`delete_${entry}`).description).toContain('There is no undo');
	});
});
