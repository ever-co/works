import { describe, expect, it } from 'vitest';

import { isWebsiteRepositoryRefusalCode, WEBSITE_REPOSITORY_REFUSAL_CODES } from './website-repository-refusal.js';

describe('website repository refusal codes', () => {
	it('names one code per way out, and one for a check without an answer', () => {
		expect(WEBSITE_REPOSITORY_REFUSAL_CODES).toEqual([
			'website_repository_not_owned',
			'website_repository_taken',
			'website_repository_shared',
			'website_repository_renamed',
			'website_repository_check_failed'
		]);
	});

	it('tells a refusal code from any other answer', () => {
		expect(isWebsiteRepositoryRefusalCode('website_repository_shared')).toBe(true);
		expect(isWebsiteRepositoryRefusalCode('website_repository_renamed')).toBe(true);
		expect(isWebsiteRepositoryRefusalCode('website_repository_missing')).toBe(false);
		expect(isWebsiteRepositoryRefusalCode(undefined)).toBe(false);
		expect(isWebsiteRepositoryRefusalCode(409)).toBe(false);
	});
});
