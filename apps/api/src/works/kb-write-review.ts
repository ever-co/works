import { BadRequestException } from '@nestjs/common';
import { KB_BASE_CONTENT_HASH_HEADER } from '@ever-works/contracts';
import type { KbReviewState } from '@ever-works/agent/entities';
import type { AuthenticatedUser } from '@src/auth/types/auth.types';
import { isHumanSession } from '../auth/machine-principal';

/**
 * Works-security (2026-10-18) — `KB_NON_SESSION_WRITES_PROPOSED` (default on):
 * a KB write made with anything but a person's interactive session — a
 * personal API key (`ew_live_…`, what an MCP client or the CLI holds) — lands
 * `proposed`, so the M7 review gate keeps it out of agent context until a
 * person accepts it. The API cannot tell an MCP client holding the owner's
 * key from the owner, and that client is a model that may be reading hostile
 * content. `false` restores the previous behaviour (accepted on write).
 * Read per request so an operator can flip it without a rebuild.
 */
export function kbNonSessionWritesProposed(env: NodeJS.ProcessEnv = process.env): boolean {
    return env.KB_NON_SESSION_WRITES_PROPOSED?.trim().toLowerCase() !== 'false';
}

/**
 * `{ reviewState: 'proposed' }` for a non-session write while
 * `KB_NON_SESSION_WRITES_PROPOSED` is on, else `{}` — for the routes that
 * create a document from something other than a request body (uploads).
 */
export function nonSessionKbReviewState(auth: AuthenticatedUser): { reviewState?: KbReviewState } {
    return !isHumanSession(auth) && kbNonSessionWritesProposed()
        ? { reviewState: 'proposed' as KbReviewState }
        : {};
}

/**
 * The `KB_BASE_CONTENT_HASH_HEADER` value: `undefined` when the header is
 * absent or empty (no check), 400 `KbBaseContentHashInvalid` when it is not a
 * SHA-256 hex digest (what `KbDocumentDto.contentHash` carries).
 */
export function parseKbBaseContentHash(raw: string | string[] | undefined): string | undefined {
    const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
    if (!value) return undefined;
    if (/^[0-9a-f]{64}$/i.test(value)) return value.toLowerCase();
    throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: 'KbBaseContentHashInvalid',
        message: `${KB_BASE_CONTENT_HASH_HEADER} must be a SHA-256 hex digest: ${value.slice(0, 80)}`,
    });
}

/** Whether an update touches what a model reads (title, body, description, class). */
export function changesKbContent(body: {
    title?: unknown;
    body?: unknown;
    description?: unknown;
    class?: unknown;
}): boolean {
    return (
        body.title !== undefined ||
        body.body !== undefined ||
        body.description !== undefined ||
        body.class !== undefined
    );
}
