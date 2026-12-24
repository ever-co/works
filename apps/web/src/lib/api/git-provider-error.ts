/** The names the API gives these errors (`FacadeExceptionFilter`), each with a `dashboard.gitProvider.*` text. */
const TEXT_KEYS = {
    GitProviderNotFoundError: 'errors.notAvailable',
    NoGitProviderError: 'selector.noProviders',
} as const;

export type GitProviderErrorKey = (typeof TEXT_KEYS)[keyof typeof TEXT_KEYS];

function isKnownName(name: unknown): name is keyof typeof TEXT_KEYS {
    return typeof name === 'string' && Object.hasOwn(TEXT_KEYS, name);
}

/** The `dashboard.gitProvider.*` key of an API error, or null for any other error. */
export function gitProviderErrorKey(name: unknown): GitProviderErrorKey | null {
    if (!isKnownName(name)) return null;
    return TEXT_KEYS[name];
}
