/**
 * Shapes shared by the Deploy tab's Environment card (client) and its server-only client / actions
 * (lane aw-env-smtp, APW-07 T24). No `'use client'`, no `server-only`: both sides import it.
 *
 * Routes:
 *  - `GET /api/works/:id/app-env` → {@link AppEnvListResponse}
 *  - `PUT /api/works/:id/app-env` → {@link AppEnvPatchResponse} with `{ values: { NAME: string | null } }`.
 *    Refusals: `400 invalidBody | tooManyNames | undeclaredName`, `403 editAccessRequired`,
 *    `409 specUnavailable`, `503 secureStorageUnavailable | storeUnavailable`.
 *
 * Neither answer ever carries a secret value — only whether one is `set` (FR-5).
 */

import {
    APP_ENV_DOTENV_MAX_BYTES,
    APP_ENV_DOTENV_MAX_LINES,
    type AppEnvListResponse,
    type AppEnvPatchResponse,
    type AppEnvPatchResultItem,
    type AppEnvVariableView,
} from '@ever-works/contracts';

export type { AppEnvListResponse, AppEnvPatchResponse, AppEnvPatchResultItem, AppEnvVariableView };

/** The code an action answers when the route is not deployed on this API (`404`). */
export const APP_ENV_ROUTE_UNAVAILABLE = 'route_unavailable';

/**
 * Lane aw-ops (APW-07 T28) — one line of a `.env` import preview
 * (`POST /api/works/:id/app-env/import-preview`). A name, a line and an action: never a value.
 */
export interface AppEnvImportPreviewLineView {
    line: number;
    name: string | null;
    action: 'add' | 'replace' | 'remove' | 'skipped' | 'refused';
    code: string | null;
    message: string | null;
}

/** The whole preview: per line, the names that would change, and FR-28's ceiling when exceeded. */
export interface AppEnvImportPreviewView {
    workId: string;
    lines: AppEnvImportPreviewLineView[];
    changes: { add: string[]; replace: string[]; remove: string[] };
    refused: number;
    limits: { code: string; message: string } | null;
    undeclared: string[];
}

/** Lane aw-ops (APW-07 T24) — `POST /api/works/:id/app-env/:name/rotate`: a version, never the value. */
export interface AppEnvRotateView {
    workId: string;
    name: string;
    version: number;
    entries: AppEnvVariableView[];
}

/** The `.env` paste the browser may send: the same limit the API checks again (FR-28). */
export const APP_ENV_IMPORT_MAX_BYTES = APP_ENV_DOTENV_MAX_BYTES;

/** The limits as the refusal's sentence names them. */
export const APP_ENV_IMPORT_LIMITS = {
    size: APP_ENV_DOTENV_MAX_BYTES / 1024,
    lines: APP_ENV_DOTENV_MAX_LINES,
} as const;

/** One action's answer. */
export interface AppEnvActionResult<T> {
    success: boolean;
    data?: T;
    error?: string;
    code?: string;
    httpStatus?: number;
    /** `undeclaredName`'s names. */
    names?: string[];
}

/** The per-value refusal codes that carry copy without parameters (`dashboard.workDetail.appEnv.errors.*`). */
export const APP_ENV_PLAIN_ERROR_CODES = [
    'invalidName',
    'reservedName',
    'valueTooLarge',
    'controlCharacter',
    'patternMismatch',
    'patternUnsupported',
    'generatedValueUseRotate',
    'neverRotateNotAcknowledged',
    'secureStorageUnavailable',
    'tooManyValues',
    'valuesTooLarge',
] as const;

/** The dependency kinds the card names (`environment.kinds.*`). */
export const APP_ENV_DEPENDENCY_KINDS = ['postgres', 'redis', 'objectStorage', 'smtp'] as const;

/** A dependency kind the card has copy for. */
export type AppEnvDependencyKindLeaf = (typeof APP_ENV_DEPENDENCY_KINDS)[number];

/** Is `kind` one the card names? (Narrows it to a typed message leaf.) */
export function isAppEnvDependencyKindLeaf(kind: unknown): kind is AppEnvDependencyKindLeaf {
    return (
        typeof kind === 'string' && (APP_ENV_DEPENDENCY_KINDS as readonly string[]).includes(kind)
    );
}

/** A per-value refusal code with copy that needs no parameters. */
export type AppEnvPlainErrorCode = (typeof APP_ENV_PLAIN_ERROR_CODES)[number];

/** Is `code` one of {@link APP_ENV_PLAIN_ERROR_CODES}? */
export function isAppEnvPlainErrorCode(code: unknown): code is AppEnvPlainErrorCode {
    return (
        typeof code === 'string' && (APP_ENV_PLAIN_ERROR_CODES as readonly string[]).includes(code)
    );
}
