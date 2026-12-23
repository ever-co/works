import { createHmac, timingSafeEqual } from 'node:crypto';
import { AUTH_SECRET } from './constants';
import {
    buildWorkspaceHref,
    parseWorkspaceSelector,
    serializeWorkspaceScope,
    type WorkspaceScope,
} from './workspace-scope';

/** Set by Next on every Server Action call, and on the request that hands one to its own page. */
const ACTION_HEADER = 'next-action';
const ACTION_FORWARDED_HEADER = 'x-action-forwarded';

/** The workspace of the address a Server Action was posted to, signed by the proxy. */
const ACTION_WORKSPACE_HEADER = 'x-ever-action-workspace';

const LOCALE_PLACEHOLDER = /^\/(?:\[locale\]|%5Blocale%5D)(?=\/|$)/i;

/** Next has handed this call to a page other than the one of its address. */
export function isForwardedAction(headers: Pick<Headers, 'has'>): boolean {
    return headers.has(ACTION_FORWARDED_HEADER);
}

function signatureOf(actionId: string, workspace: string): Buffer | null {
    if (!AUTH_SECRET) return null;
    const signed = `forwarded-action:${actionId}:${workspace}`;
    return createHmac('sha256', AUTH_SECRET).update(signed, 'utf8').digest();
}

/** Notes the workspace of the address on a Server Action call, for the case that Next forwards it. */
export function noteActionWorkspace(headers: Headers, scope: WorkspaceScope): void {
    headers.delete(ACTION_WORKSPACE_HEADER);
    const actionId = headers.get(ACTION_HEADER);
    if (!actionId) return;

    const workspace = serializeWorkspaceScope(scope);
    const signature = signatureOf(actionId, workspace);
    if (!signature) return;
    headers.set(ACTION_WORKSPACE_HEADER, `${workspace}.${signature.toString('hex')}`);
}

function notedActionWorkspace(headers: Headers): WorkspaceScope | null {
    const actionId = headers.get(ACTION_HEADER) ?? '';
    const note = headers.get(ACTION_WORKSPACE_HEADER) ?? '';
    const separator = note.lastIndexOf('.');
    const workspace = note.slice(0, separator);
    const received = Buffer.from(note.slice(separator + 1), 'hex');

    const expected = signatureOf(actionId, workspace);
    if (!expected || received.length !== expected.length) return null;
    if (!timingSafeEqual(received, expected)) return null;
    return parseWorkspaceSelector(workspace);
}

/**
 * The address a forwarded Server Action belongs to, or `null` for every other request.
 *
 * An action still queued when the person opens another page is posted to that page's address. Next
 * then forwards it to the route pattern of the page that owns it (`/[locale]/settings/digest`),
 * which is no address of ours: the locale never shows in one, and the workspace is missing.
 */
export function forwardedActionPathname(pathname: string, headers: Headers): string | null {
    const isForwarded = isForwardedAction(headers);
    if (!isForwarded || !LOCALE_PLACEHOLDER.test(pathname)) return null;

    // Without a workspace of its own the action must not run in a guessed one.
    const scope = notedActionWorkspace(headers);
    if (!scope) return null;

    const pagePath = pathname.replace(LOCALE_PLACEHOLDER, '') || '/';
    return buildWorkspaceHref(scope, pagePath);
}
