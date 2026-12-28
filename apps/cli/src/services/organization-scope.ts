/** The header the API reads to know in which organization a request works. */
export const ORGANIZATION_HEADER = 'x-scope-slug';

/** The MCP server reads the same variable, so one setting serves both programs. */
export const ORGANIZATION_VARIABLE = 'EVER_WORKS_SCOPE_SLUG';

/** What a person types to work outside every organization. */
export const PERSONAL_WORKSPACE = 'personal';

/** The API's own word for the personal workspace; the MCP server accepts it in the variable. */
const PERSONAL_SENTINEL = '@personal';

const SHORT_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHORT_NAME_MAX_LENGTH = 128;

export type OrganizationSource = 'option' | 'variable' | 'saved';

export interface OrganizationChoice {
    /** The short name of the organization, or null for the personal workspace. */
    slug: string | null;
    /** Where the choice comes from, or null when nobody chose anything. */
    source: OrganizationSource | null;
}

/** The value of `--org` of the running command. */
let requestedOrganization: string | undefined;

export function requestOrganization(value: string | undefined): void {
    requestedOrganization = value;
}

/** The short name in `value`, or null for the personal workspace. Throws for any other text. */
export function parseOrganization(value: string, label: string): string | null {
    const name = value.trim().toLowerCase();
    const isPersonal = name === PERSONAL_WORKSPACE || name === PERSONAL_SENTINEL;
    if (isPersonal) {
        return null;
    }
    const isShortName = name.length <= SHORT_NAME_MAX_LENGTH && SHORT_NAME_PATTERN.test(name);
    if (!isShortName) {
        throw new Error(
            `${label} takes the short name of an organization (small letters, digits and single dashes) or "${PERSONAL_WORKSPACE}". "works org list" shows your organizations.`,
        );
    }
    return name;
}

/** `--org` wins over the variable, and the variable over the choice saved by `works org use`. */
export function chooseOrganization(savedOrganization?: string): OrganizationChoice {
    if (requestedOrganization !== undefined) {
        return { slug: parseOrganization(requestedOrganization, '--org'), source: 'option' };
    }
    const variable = process.env[ORGANIZATION_VARIABLE]?.trim();
    if (variable) {
        return { slug: parseOrganization(variable, ORGANIZATION_VARIABLE), source: 'variable' };
    }
    if (savedOrganization) {
        return { slug: savedOrganization, source: 'saved' };
    }
    return { slug: null, source: null };
}

/**
 * Requests about the person, not about an organization. They go out without the header, so a
 * wrong choice never stands in the way of signing in or of choosing another organization.
 */
const PERSONAL_REQUESTS = [/^\/auth\//, /^\/organizations(\?|$)/];

export function isPersonalRequest(url: string | undefined): boolean {
    return PERSONAL_REQUESTS.some((pattern) => pattern.test(url ?? ''));
}

const HOW_TO_CHANGE: Record<OrganizationSource, string> = {
    option: '"works org list" shows the names --org takes.',
    variable: `Change or remove the variable ${ORGANIZATION_VARIABLE}; "works org list" shows the names it takes.`,
    saved: `Run "works org use ${PERSONAL_WORKSPACE}" to go back to your personal workspace, or "works org list" to pick another one.`,
};

/** The API's answers to a request whose organization is unknown or belongs to somebody else. */
const REFUSALS = [
    /^Slug '.*' not found$/,
    /^Organization not found$/,
    /^Scope does not (belong to authenticated user|match the run credential)$/,
];

interface RefusedResponse {
    status?: number;
    data?: { message?: unknown };
}

/** The API refused the organization itself. Keeps `response`, which the commands read. */
export class OrganizationRefusedError extends Error {
    readonly response: { status: number; data: { message: string } };

    constructor(slug: string, source: OrganizationSource, status: number) {
        const message = `The organization "${slug}" does not exist, or you are not a member of it. ${HOW_TO_CHANGE[source]}`;
        super(message);
        this.name = 'OrganizationRefusedError';
        this.response = { status, data: { message } };
    }
}

export function isOrganizationRefusal(response: RefusedResponse | undefined): boolean {
    const isRefusalStatus = response?.status === 403 || response?.status === 404;
    const message = response?.data?.message;
    if (!isRefusalStatus || typeof message !== 'string') {
        return false;
    }
    return REFUSALS.some((pattern) => pattern.test(message));
}

interface SignedInAccount {
    email?: string;
    apiUrl: string;
    organization?: string;
}

/**
 * A person who signs in again stays in the organization they chose. Another account, or the
 * same one on another server, starts in its personal workspace.
 */
export function keepOrganization<T extends SignedInAccount>(
    previous: SignedInAccount | null,
    next: T,
): T & { organization?: string } {
    const isSameServer = previous?.apiUrl === next.apiUrl;
    const isSamePerson = Boolean(next.email) && previous?.email === next.email;
    if (!isSameServer || !isSamePerson || !previous?.organization) {
        return next;
    }
    return { ...next, organization: previous.organization };
}
