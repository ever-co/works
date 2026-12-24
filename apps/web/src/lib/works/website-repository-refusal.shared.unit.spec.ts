import { describe, expect, it } from 'vitest';
import { WEBSITE_REPOSITORY_REFUSAL_CODES } from '@ever-works/contracts/api';
import en from '../../../messages/en.json';
import { websiteRepositoryRefusalOf } from './website-repository-refusal.shared';

describe('websiteRepositoryRefusalOf', () => {
    it('gives the sentence of every refusal code, each naming the repository', () => {
        for (const code of WEBSITE_REPOSITORY_REFUSAL_CODES) {
            const refusal = websiteRepositoryRefusalOf(code, 'mara-lind/bakery-website');

            expect(refusal?.repository).toBe('mara-lind/bakery-website');
            const sentence = en.api.websiteRepositoryRefusals[refusal!.key];
            expect(sentence).toContain('{repository}');
        }
    });

    it('tells the ways a repository is refused apart', () => {
        expect(websiteRepositoryRefusalOf('website_repository_taken', 'a/b')?.key).toBe('taken');
        expect(websiteRepositoryRefusalOf('website_repository_shared', 'a/b')?.key).toBe('shared');
        expect(websiteRepositoryRefusalOf('website_repository_renamed', 'a/b')?.key).toBe(
            'renamed',
        );
        expect(websiteRepositoryRefusalOf('website_repository_not_owned', 'a/b')?.key).toBe(
            'notOwned',
        );
    });

    it('keeps the API sentence for another code, or for a refusal that names no repository', () => {
        expect(websiteRepositoryRefusalOf('DEMO_DISABLED', 'a/b')).toBeNull();
        expect(websiteRepositoryRefusalOf(undefined, 'a/b')).toBeNull();
        expect(websiteRepositoryRefusalOf('website_repository_taken', undefined)).toBeNull();
        expect(websiteRepositoryRefusalOf('website_repository_taken', '')).toBeNull();
    });
});
