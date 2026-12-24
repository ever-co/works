/**
 * The codes a refusal to write to a website repository answers with; nothing was written to it.
 * `not_owned`: the Work's record names another repository; `taken`: it holds nothing made for
 * the Work; `shared`: it is the website of another Work too; `renamed`: the Work's name now leads
 * on to a repository renamed or moved away from it, which may be the Work's own website, to be
 * renamed back; `check_failed`: the check got no answer and can be tried again. The refusal
 * also carries the repository's full name.
 */
export const WEBSITE_REPOSITORY_REFUSAL_CODES = [
	'website_repository_not_owned',
	'website_repository_taken',
	'website_repository_shared',
	'website_repository_renamed',
	'website_repository_check_failed'
] as const;

export type WebsiteRepositoryRefusalCode = (typeof WEBSITE_REPOSITORY_REFUSAL_CODES)[number];

/** Whether `code` is the code of a refusal to write to a website repository. */
export function isWebsiteRepositoryRefusalCode(code: unknown): code is WebsiteRepositoryRefusalCode {
	if (typeof code !== 'string') {
		return false;
	}
	const codes: readonly string[] = WEBSITE_REPOSITORY_REFUSAL_CODES;
	return codes.includes(code);
}
