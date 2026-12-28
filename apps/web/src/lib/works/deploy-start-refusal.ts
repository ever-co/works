/** The code the API sends with a website deploy that GitHub refused to start. */
const DEPLOY_START_REFUSED = 'DEPLOY_START_REFUSED';

/** The reasons of the API, each with an `actions.deploy.startRefused.*` text. */
const TEXT_KEYS = {
    permission: 'permission',
    'rate-limit': 'rateLimit',
    unavailable: 'unavailable',
    'workflow-not-found': 'workflowNotFound',
    'workflow-rejected': 'workflowRejected',
    'start-file-not-added': 'startFileNotAdded',
    'start-file-unknown': 'startFileUnknown',
} as const;

export type DeployStartRefusalKey = (typeof TEXT_KEYS)[keyof typeof TEXT_KEYS];

/** The fields an `ApiResponseError` adds to an error. */
type RefusalCarrier = Error & { code?: unknown; details?: Record<string, unknown> };

function isKnownReason(reason: unknown): reason is keyof typeof TEXT_KEYS {
    return typeof reason === 'string' && Object.hasOwn(TEXT_KEYS, reason);
}

/** Why GitHub did not start the deploy, as the key of its text; null for any other error. */
export function deployStartRefusalKey(error: unknown): DeployStartRefusalKey | null {
    if (!(error instanceof Error)) return null;
    const { code, details } = error as RefusalCarrier;
    if (code !== DEPLOY_START_REFUSED) return null;
    const reason = details?.reason;
    if (!isKnownReason(reason)) return null;
    return TEXT_KEYS[reason];
}
