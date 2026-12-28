import { WORK_KINDS, type WorkKind } from '@ever-works/contracts';
import { isHiddenWhenDisabled } from './flag-gated-kinds';

/**
 * The type filter of the Works page. It lives in the address (`/works?kind=project`), so a
 * filtered list can be bookmarked and shared. No `'use client'` here: the page reads the address
 * on the server and the list reads it in the browser.
 */
export const WORK_KIND_FILTER_PARAM = 'kind';

const KNOWN_KINDS: readonly string[] = WORK_KINDS;

function isKnownWorkKind(value: string): value is WorkKind {
    return KNOWN_KINDS.includes(value);
}

/** The type an address asks for; `null` (every type) when it names none, or one nobody knows. */
export function readWorkKindFilter(value: string | string[] | null | undefined): WorkKind | null {
    if (typeof value !== 'string') return null;
    const kind = value.trim().toLowerCase();
    if (!isKnownWorkKind(kind)) return null;
    return kind;
}

/** The same address with the type set, or without one. Everything else in it stays. */
export function withWorkKindFilter(address: string, kind: WorkKind | null): string {
    const url = new URL(address);
    if (kind) {
        url.searchParams.set(WORK_KIND_FILTER_PARAM, kind);
    } else {
        url.searchParams.delete(WORK_KIND_FILTER_PARAM);
    }
    return url.toString();
}

/**
 * The types the filter offers. A type this installation keeps out of sight while it is switched
 * off is left out here too, unless the address already asks for it.
 */
export function workKindFilterChoices(options: {
    disabledKinds: readonly string[];
    projectWorksEnabled: boolean;
    selected: WorkKind | null;
}): WorkKind[] {
    const { disabledKinds, projectWorksEnabled, selected } = options;
    return WORK_KINDS.filter((kind) => {
        if (kind === selected) return true;
        if (kind === 'project') return projectWorksEnabled;
        const isHidden = isHiddenWhenDisabled(kind) && disabledKinds.includes(kind);
        return !isHidden;
    });
}
