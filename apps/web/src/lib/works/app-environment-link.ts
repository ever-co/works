import { ROUTES } from '@/lib/constants';

/**
 * The way from a build that waits for a value to the place where the value is set: the Environment
 * card of the App's Deploy page. No `'use client'` and no `server-only`: both sides may build it.
 */
export const APP_ENVIRONMENT_ANCHOR = 'environment';

/** The address can be typed by anybody, so nothing but the characters of a name is taken from it. */
const NAME_IN_ADDRESS = /^[A-Za-z0-9_]{1,128}$/;

export function readEnvironmentName(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    if (!NAME_IN_ADDRESS.test(value)) return null;
    return value;
}

export function appEnvironmentHref(workId: string, name?: unknown): string {
    const page = ROUTES.DASHBOARD_WORK_DEPLOY(workId);
    const askedName = readEnvironmentName(name);
    const query = askedName ? `?name=${askedName}` : '';
    return `${page}${query}#${APP_ENVIRONMENT_ANCHOR}`;
}
