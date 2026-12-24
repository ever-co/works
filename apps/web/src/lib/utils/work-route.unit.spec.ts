import { describe, expect, it } from 'vitest';
import { getComparisonSlug, getWorkPart } from './work-route';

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

describe('getComparisonSlug', () => {
    it.each([
        ['/works/w1/generator/comparisons/basil-or-mint', 'basil-or-mint'],
        ['/works/w1/generator/comparisons/100%25-basil', '100%-basil'],
        ['/works/w1/generator/comparisons', null],
        ['/works/w1/generator', null],
        ['/works/w1/kb/comparisons/basil-or-mint', null],
        ['/works/comparisons/items', null],
    ])('reads the comparison of %s', (pathname, slug) => {
        expect(getComparisonSlug(pathname)).toBe(slug);
    });
});
