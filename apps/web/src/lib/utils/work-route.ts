import { decodeAddressPart } from './address-part';

const WORKS_SEGMENT = 'works';
const NON_WORK_DETAIL_SEGMENTS = new Set(['new']);

const getPathSegments = (pathname: string): string[] => pathname.split('/').filter(Boolean);

export function getWorkIdFromPath(pathname: string): string | null {
    const segments = getPathSegments(pathname);

    if (segments[0] !== WORKS_SEGMENT || segments.length < 2) {
        return null;
    }

    const workId = segments[1];

    if (!workId || NON_WORK_DETAIL_SEGMENTS.has(workId)) {
        return null;
    }

    return workId;
}

export function isWorkDetailPath(pathname: string): boolean {
    return getWorkIdFromPath(pathname) !== null;
}

/** The part of a Work a page belongs to, such as `items` or `settings`: `null` on its first page. */
export function getWorkPart(pathname: string): string | null {
    if (!isWorkDetailPath(pathname)) {
        return null;
    }

    return getPathSegments(pathname)[2] ?? null;
}

/** The comparison a page shows: `null` on every other page. */
export function getComparisonSlug(pathname: string): string | null {
    if (getWorkPart(pathname) !== 'generator') {
        return null;
    }

    const [page, slug] = getPathSegments(pathname).slice(3);
    if (page !== 'comparisons') {
        return null;
    }

    if (!slug) {
        return null;
    }

    return decodeAddressPart(slug);
}

export function replaceWorkIdInPath(pathname: string, nextWorkId: string): string | null {
    const trimmedWorkId = nextWorkId.trim();
    if (!trimmedWorkId) {
        return null;
    }

    const segments = getPathSegments(pathname);

    if (!getWorkIdFromPath(pathname)) {
        return null;
    }

    segments[1] = trimmedWorkId;

    return `/${segments.join('/')}`;
}
