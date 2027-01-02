/** The refusals of the API, each with an `actions.deploy.goBack.*` text. */
const TEXT_KEYS = {
    deployment_version_unknown: 'versionUnknown',
    deployment_in_progress: 'inProgress',
    website_start_file_too_old: 'startFileTooOld',
    rollback_not_started: 'notStarted',
} as const;

export type WebsiteRollbackRefusalKey = (typeof TEXT_KEYS)[keyof typeof TEXT_KEYS];

/** The field an `ApiResponseError` adds to an error. */
type RefusalCarrier = Error & { code?: unknown };

function isKnownCode(code: unknown): code is keyof typeof TEXT_KEYS {
    return typeof code === 'string' && Object.hasOwn(TEXT_KEYS, code);
}

/** Why the website did not go back to an earlier version, as the key of its text. */
export function websiteRollbackRefusalKey(error: unknown): WebsiteRollbackRefusalKey | null {
    if (!(error instanceof Error)) return null;
    const { code } = error as RefusalCarrier;
    if (!isKnownCode(code)) return null;
    return TEXT_KEYS[code];
}
