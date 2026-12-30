import { describe, expect, it } from 'vitest';
import { entryNameKey, isSameEntryName, slugifyOrHash } from '../index.js';

const DIFFERENT_NAMES = [
	['Старая заметка', 'Новая заметка', 'Синий чайник'],
	['Отчёт 2026', 'План 2026'],
	['ملاحظة قديمة', 'ملاحظة جديدة'],
	['פתק ישן', 'פתק חדש'],
	['旧笔记', '新笔记'],
	['AIアシスタント', 'AIノート', 'AI'],
	['오래된 메모', '새로운 메모'],
	['पुराना नोट', 'नया नोट'],
	['บันทึกเก่า', 'บันทึกใหม่'],
	['🫖', '🎈'],
	['!!!', '???'],
	['C', 'C++', 'C#'],
	['Data Bot', 'DataBot']
];

const SAME_NAMES = [
	['Next.js', 'NextJS'],
	['Acme, Inc.', 'Acme Inc'],
	['Новая заметка', ' новая  Заметка'],
	['Отчёт', 'Отчет'],
	['!!!', ' !!! ']
];

describe('slugifyOrHash', () => {
	/** Written down before the rule was shared: stored items are compared with these. */
	it.each([
		['Old note', 'old-note'],
		['  Two  spaces  ', 'two-spaces'],
		['Next.js', 'nextjs'],
		['C++', 'c'],
		['Acme, Inc.', 'acme-inc'],
		['Rock & Roll', 'rock-roll'],
		['foo_bar', 'foo_bar'],
		['A - B', 'a-b'],
		['-lead', '-lead'],
		['trail-', 'trail-'],
		['GPT-4 (Turbo)', 'gpt-4-turbo'],
		['3D', '3d'],
		['a/b', 'ab'],
		['Tab\tand\nline', 'tab-and-line'],
		['Café Latté', 'cafe-latte']
	])('gives "%s" the slug it always had', (name, slug) => {
		expect(slugifyOrHash(name, 'item')).toBe(slug);
	});

	it.each([
		['Новая заметка', 'item-f653f99e10'],
		['新笔记', 'item-4fda7b9a5c']
	])('gives "%s" the slug the platform stores it under', (name, slug) => {
		expect(slugifyOrHash(name, 'item')).toBe(slug);
	});
});

describe('entryNameKey', () => {
	it.each(DIFFERENT_NAMES)('is another one for each of "%s", "%s"', (...names) => {
		expect(new Set(names.map(entryNameKey)).size).toBe(names.length);
	});

	it.each(SAME_NAMES)('is the same for "%s" and "%s"', (one, other) => {
		expect(entryNameKey(one)).toBe(entryNameKey(other));
	});

	it('agrees with isSameEntryName about every two names', () => {
		const names = [...DIFFERENT_NAMES, ...SAME_NAMES].flat();
		for (const one of names) {
			for (const other of names) {
				expect(entryNameKey(one) === entryNameKey(other)).toBe(isSameEntryName(one, other));
			}
		}
	});
});
