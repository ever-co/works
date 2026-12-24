import { describe, expect, it } from 'vitest';
import { getWorkPart } from './work-route';

describe('getWorkPart', () => {
    it.each([
        ['/works/w1/items', 'items'],
        ['/works/w1/settings/members', 'settings'],
        ['/works/w1/kb/tasks/plan.md', 'kb'],
        ['/works/w1', null],
        ['/works/new', null],
        ['/works', null],
        ['/tasks', null],
    ])('reads the part of %s', (pathname, part) => {
        expect(getWorkPart(pathname)).toBe(part);
    });
});
