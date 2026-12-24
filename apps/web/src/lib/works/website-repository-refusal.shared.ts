import type { WebsiteRepositoryRefusalCode } from '@ever-works/contracts/api';

/**
 * The API's codes for a website repository it refused to write to, mapped to their
 * `api.websiteRepositoryRefusals.*` sentence. Both the API client (server) and the run's error
 * popup (client) read it, so it carries no directive. A code missing here, or a refusal that names
 * no repository (an older API), keeps the API's own English sentence.
 */
const WEBSITE_REPOSITORY_REFUSAL_KEYS = {
    website_repository_not_owned: 'notOwned',
    website_repository_taken: 'taken',
    website_repository_shared: 'shared',
    website_repository_renamed: 'renamed',
    website_repository_check_failed: 'checkFailed',
} as const satisfies Record<WebsiteRepositoryRefusalCode, string>;

export type WebsiteRepositoryRefusalKey =
    (typeof WEBSITE_REPOSITORY_REFUSAL_KEYS)[keyof typeof WEBSITE_REPOSITORY_REFUSAL_KEYS];

/** The sentence of a refusal and the repository it names. */
export interface WebsiteRepositoryRefusal {
    key: WebsiteRepositoryRefusalKey;
    repository: string;
}

/** The sentence for an API error `code` and the `repository` it names, or null for any other. */
export function websiteRepositoryRefusalOf(
    code: unknown,
    repository: unknown,
): WebsiteRepositoryRefusal | null {
    if (typeof code !== 'string' || !Object.hasOwn(WEBSITE_REPOSITORY_REFUSAL_KEYS, code)) {
        return null;
    }
    if (typeof repository !== 'string' || repository === '') {
        return null;
    }
    const key = WEBSITE_REPOSITORY_REFUSAL_KEYS[code as WebsiteRepositoryRefusalCode];
    return { key, repository };
}
