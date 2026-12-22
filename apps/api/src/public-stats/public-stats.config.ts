/**
 * Configuration of the public statistics route (`GET /api/public/stats`), read
 * from the environment ONCE at boot.
 *
 * | Variable                                | Default      | Meaning |
 * |-----------------------------------------|--------------|---------|
 * | `EVER_PUBLIC_STATS_ENABLED`             | unset ⇒ off  | `true` ⇒ the route exists; unset, empty, `false` or any other value ⇒ the module is not loaded and the route answers 404 |
 * | `EVER_PUBLIC_STATS_OWN_ORGANIZATION_IDS`| unset ⇒ none | comma-separated Organization ids counted a second time under `own`; empty ⇒ the response has no `own` key |
 *
 * A malformed Organization id is dropped and reported once in
 * {@link PublicStatsConfig.warnings} (machine tokens, never the value itself).
 */
export interface PublicStatsConfig {
    /** Whether the route answers at all. */
    readonly enabled: boolean;
    /** The Organizations counted under `own`: lower-case UUIDs, no duplicates. */
    readonly ownOrganizationIds: readonly string[];
    readonly warnings: readonly string[];
}

/** How many Organizations `own` may cover — the bound on the `IN (…)` list of every query. */
export const PUBLIC_STATS_MAX_OWN_ORGANIZATIONS = 50;

/**
 * `organizations.id` is a UUID column. On Postgres, comparing it with
 * anything else is an error, so one mistyped id would fail every query.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Env = Readonly<Record<string, string | undefined>>;

/**
 * The switch. Only `true` is on. Unset, empty, `false` and ANY other value
 * (`1`, `yes`, `True`) are off: a switch that makes numbers public fails
 * closed.
 */
export function isPublicStatsEnabled(env: Env = process.env): boolean {
    return env.EVER_PUBLIC_STATS_ENABLED?.trim() === 'true';
}

/** Whether the switch holds something other than unset, empty, `true` or `false`. */
function isUnrecognisedSwitch(raw: string | undefined): boolean {
    const value = raw?.trim() ?? '';
    return value !== '' && value !== 'true' && value !== 'false';
}

interface OwnOrganizationIds {
    readonly ids: readonly string[];
    readonly malformed: boolean;
    readonly overLimit: boolean;
}

/** The comma-separated list as lower-case UUIDs, one of each, at most the limit. */
function readOwnOrganizationIds(raw: string | undefined): OwnOrganizationIds {
    const candidates = (raw ?? '')
        .split(',')
        .map((part) => part.trim().toLowerCase())
        .filter((id) => id !== '');
    const wellFormed = [...new Set(candidates.filter((id) => UUID_PATTERN.test(id)))];
    return {
        ids: wellFormed.slice(0, PUBLIC_STATS_MAX_OWN_ORGANIZATIONS),
        malformed: wellFormed.length < new Set(candidates).size,
        overLimit: wellFormed.length > PUBLIC_STATS_MAX_OWN_ORGANIZATIONS,
    };
}

export function readPublicStatsConfig(env: Env = process.env): PublicStatsConfig {
    const warnings: string[] = [];
    if (isUnrecognisedSwitch(env.EVER_PUBLIC_STATS_ENABLED)) {
        warnings.push('EVER_PUBLIC_STATS_ENABLED:unrecognised_value_treated_as_off');
    }

    const own = readOwnOrganizationIds(env.EVER_PUBLIC_STATS_OWN_ORGANIZATION_IDS);
    if (own.malformed) warnings.push('EVER_PUBLIC_STATS_OWN_ORGANIZATION_IDS:malformed_id_ignored');
    if (own.overLimit) warnings.push('EVER_PUBLIC_STATS_OWN_ORGANIZATION_IDS:over_limit_ignored');

    return {
        enabled: isPublicStatsEnabled(env),
        ownOrganizationIds: [...own.ids],
        warnings,
    };
}
