import { describe, expect, it } from 'vitest';

import { shownShareOfCap } from './cap-share.js';

describe('shownShareOfCap', () => {
	it('rounds the share of the cap to a whole percent', () => {
		expect(shownShareOfCap(5_000, 10_000)).toBe(50);
		expect(shownShareOfCap(7_549, 10_000)).toBe(75);
	});

	it('rounds a half percent up, as a person does', () => {
		expect(shownShareOfCap(145, 1_000)).toBe(15);
		expect(shownShareOfCap(12_550, 10_000)).toBe(126);
		expect(shownShareOfCap(595, 10_000, 1)).toBe(6);
	});

	it('says how far past the cap the spending went', () => {
		expect(shownShareOfCap(25_000, 10_000)).toBe(250);
		expect(shownShareOfCap(10_000, 10_000)).toBe(100);
	});

	it('never says the whole cap while the spend is below it', () => {
		expect(shownShareOfCap(9_960, 10_000)).toBe(99);
		expect(shownShareOfCap(9_999, 10_000, 1)).toBe(99.9);
	});

	it('keeps the decimals it is asked for', () => {
		expect(shownShareOfCap(2_500, 10_000, 1)).toBe(25);
		expect(shownShareOfCap(3_754, 10_000, 1)).toBe(37.5);
	});

	it('says the whole cap with decimals once the spend reaches it', () => {
		expect(shownShareOfCap(5_000, 5_000, 1)).toBe(100);
		expect(shownShareOfCap(5_000, 5_000, 2)).toBe(100);
		expect(shownShareOfCap(5_001, 5_000, 2)).toBe(100.02);
	});

	it('answers 0 without a cap', () => {
		expect(shownShareOfCap(500, 0)).toBe(0);
		expect(shownShareOfCap(500, -100)).toBe(0);
	});
});
