import { redactSecrets } from '@ever-works/contracts';
import type { ListedDeployment } from '@/lib/api/plugins-capabilities/deploy';
import { safeWebUrl } from '@/lib/utils/safe-link';
import { LONGEST_SITE_BUILD_MS } from './work-site';

/** What the API records when GitHub does not take the start of the build. */
const BUILD_NOT_STARTED_ERROR = 'Workflow dispatch failed';
const LONGEST_REPORT = 400;
const EVER_WORKS_TARGET = 'k8s:ever-works';
const EVER_WORKS_NAME = 'Ever Works';
/** As long as GitHub shows a commit. */
const SHORT_VERSION = 7;

const RESULT_OF_STATE = {
    READY: 'online',
    ERROR: 'failed',
    TIMEOUT: 'timedOut',
    CANCELED: 'canceled',
} as const;

const START_OF_TRIGGER = {
    manual: 'person',
    scheduled: 'schedule',
    'data-change': 'contentChange',
    'template-update': 'templateUpdate',
} as const;

const PLACE_OF_TARGET = {
    'k8s:custom-kubeconfig': 'ownCluster',
    'k8s:k8s-works-shared': 'sharedCluster',
    'k8s:k8s-works': 'internalCluster',
    'cloudflare:own': 'ownAccount',
    'cloudflare:platform': 'platformAccount',
} as const;

export type WebsiteDeploymentResult =
    (typeof RESULT_OF_STATE)[keyof typeof RESULT_OF_STATE] | 'inProgress' | 'unknown';

export type WebsiteDeploymentStart =
    (typeof START_OF_TRIGGER)[keyof typeof START_OF_TRIGGER] | 'formerMember';

export type WebsiteDeploymentPlace = (typeof PLACE_OF_TARGET)[keyof typeof PLACE_OF_TARGET];

/** The sentence that explains a deployment that did not end online. */
export type WebsiteDeploymentNote =
    'buildNotStarted' | 'reported' | 'noReason' | 'timedOut' | 'canceled' | 'unknown';

/** What the Deploy tab shows of one deployment. Nothing else of the row goes to the browser. */
export interface WebsiteDeploymentView {
    id: string;
    createdAt: string;
    result: WebsiteDeploymentResult;
    providerName: string;
    place: WebsiteDeploymentPlace | null;
    startedBy: WebsiteDeploymentStart | null;
    personName: string | null;
    note: WebsiteDeploymentNote | null;
    /** The words of the host or of GitHub that belong to the note `reported`. */
    report: string | null;
    address: string | null;
    /** The version the website can go back to. Null for the version that is online now. */
    earlierVersion: string | null;
}

export interface WebsiteDeploymentNames {
    /** The names of the deployment plugins by their id. */
    providers: ReadonlyMap<string, string>;
    /** The names of the owner and the members by their id. */
    people: ReadonlyMap<string, string>;
}

function valueOf<Value>(values: Readonly<Record<string, Value>>, key: string): Value | null {
    if (!Object.hasOwn(values, key)) return null;
    return values[key];
}

function resultOf(deployment: ListedDeployment, now: number): WebsiteDeploymentResult {
    const ending = valueOf<WebsiteDeploymentResult>(RESULT_OF_STATE, deployment.state);
    if (ending) return ending;

    const age = now - Date.parse(deployment.createdAt);
    const canStillBeRunning = age < LONGEST_SITE_BUILD_MS;
    if (canStillBeRunning) return 'inProgress';
    return 'unknown';
}

function noteOf(result: WebsiteDeploymentResult, error: string): WebsiteDeploymentNote | null {
    if (result === 'online' || result === 'inProgress') return null;
    if (result !== 'failed') return result;
    if (error === BUILD_NOT_STARTED_ERROR) return 'buildNotStarted';
    if (error) return 'reported';
    return 'noReason';
}

function reportOf(error: string): string {
    const { cleaned } = redactSecrets(error);
    if (cleaned.length <= LONGEST_REPORT) return cleaned;
    return `${cleaned.slice(0, LONGEST_REPORT)}…`;
}

/** The target of a member's own cluster ends with a fingerprint of it, which stays on the server. */
function placeOf(target: string): WebsiteDeploymentPlace | null {
    const [provider, place] = target.split(':');
    return valueOf<WebsiteDeploymentPlace>(PLACE_OF_TARGET, `${provider}:${place}`);
}

function providerNameOf(deployment: ListedDeployment, names: WebsiteDeploymentNames): string {
    if (deployment.deployTarget === EVER_WORKS_TARGET) return EVER_WORKS_NAME;
    return names.providers.get(deployment.provider) ?? deployment.provider;
}

/** The names hold everybody who can deploy now, unless they could not be read. */
function startOf(
    { triggerSource, requestedByUserId }: ListedDeployment,
    { people }: WebsiteDeploymentNames,
): WebsiteDeploymentStart | null {
    const start = valueOf<WebsiteDeploymentStart>(START_OF_TRIGGER, triggerSource);
    if (start !== 'person') return start;
    if (!requestedByUserId) return start;

    const areNamesKnown = people.size > 0;
    const isOnTeam = people.has(requestedByUserId);
    if (areNamesKnown && !isOnTeam) return 'formerMember';
    return start;
}

function earlierVersionOf(
    { commitSha }: ListedDeployment,
    isOnline: boolean,
    liveCommit: string | null,
): string | null {
    if (!isOnline || !commitSha) return null;
    if (commitSha === liveCommit) return null;
    return commitSha.slice(0, SHORT_VERSION);
}

function viewOf(
    deployment: ListedDeployment,
    names: WebsiteDeploymentNames,
    now: number,
    liveCommit: string | null,
): WebsiteDeploymentView {
    const error = deployment.lastError?.trim() ?? '';
    const result = resultOf(deployment, now);
    const note = noteOf(result, error);
    const isOnline = result === 'online';
    const isReported = note === 'reported';

    return {
        id: deployment.id,
        createdAt: deployment.createdAt,
        result,
        providerName: providerNameOf(deployment, names),
        place: placeOf(deployment.deployTarget ?? ''),
        startedBy: startOf(deployment, names),
        personName: names.people.get(deployment.requestedByUserId ?? '') ?? null,
        note,
        report: isReported ? reportOf(error) : null,
        address: isOnline ? safeWebUrl(deployment.website) : null,
        earlierVersion: earlierVersionOf(deployment, isOnline, liveCommit),
    };
}

/** The deployments that put the website online or tried to. A preview never does. */
export function websiteDeploymentViews(
    deployments: readonly ListedDeployment[],
    names: WebsiteDeploymentNames,
    now: number,
): WebsiteDeploymentView[] {
    const production = deployments.filter(({ environment }) => environment === 'production');
    const live = production.find((deployment) => resultOf(deployment, now) === 'online');
    const liveCommit = live?.commitSha ?? null;
    return production.map((deployment) => viewOf(deployment, names, now, liveCommit));
}
