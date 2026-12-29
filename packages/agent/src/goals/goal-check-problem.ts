import { HttpException } from '@nestjs/common';
import type { GoalCheckProblem } from '@ever-works/contracts';
import { BudgetExceededException } from '../budgets/budget-exceeded.exception';
import { NoProviderError, ProviderNotFoundError } from '../facades/base.facade';

/** After so many failed checks in a row the owner is told once. */
export const GOAL_CHECK_FAILURES_BEFORE_NOTICE = 3;

/** How deep the cause of an error is looked for: facade, plugin, HTTP client, socket. */
const MAX_CAUSES = 5;

/** What the metric plugins, the built-in Work source and Node call their problems. */
const PROBLEM_BY_CODE: Readonly<Record<string, GoalCheckProblem>> = {
    auth_error: 'keyRefused',
    timeout: 'notReachable',
    ssrf_blocked: 'notReachable',
    redirect_blocked: 'notReachable',
    ECONNREFUSED: 'notReachable',
    ECONNRESET: 'notReachable',
    ENOTFOUND: 'notReachable',
    ETIMEDOUT: 'notReachable',
    EAI_AGAIN: 'notReachable',
    EHOSTUNREACH: 'notReachable',
    UND_ERR_CONNECT_TIMEOUT: 'notReachable',
    unknown_metric: 'numberMissing',
    unsupported_window: 'numberMissing',
    value_not_found: 'numberMissing',
    value_not_numeric: 'numberMissing',
    metricUnknown: 'numberMissing',
    windowNotSupported: 'numberMissing',
    invalid_settings: 'settingsMissing',
    analyticsNotConnected: 'notConnected',
    workMissing: 'notConnected',
    workUnavailable: 'notConnected',
};

/** For the notification, which is written in English like every other one. */
const SENTENCES: Readonly<Record<GoalCheckProblem, string>> = {
    keyRefused: 'Its key was refused.',
    notReachable: 'The source could not be reached.',
    numberMissing: 'The source has no such number.',
    capReached: 'The spending limit is reached.',
    notConnected: 'The source is not installed, or it is switched off.',
    settingsMissing: 'A setting of the source is missing.',
    noAnswer: 'The source gave no answer.',
};

interface ErrorDetails {
    readonly code?: unknown;
    readonly status?: unknown;
    readonly statusCode?: unknown;
    readonly cause?: unknown;
}

function detailsOf(error: unknown): ErrorDetails {
    if (error instanceof HttpException) {
        const body = error.getResponse();
        if (typeof body === 'object') return body as ErrorDetails;
        return {};
    }
    if (typeof error === 'object' && error !== null) return error as ErrorDetails;
    return {};
}

/** The HTTP status the source answered with. A refusal of our own API is no answer of a source. */
function sourceStatusOf(error: unknown): number | null {
    if (error instanceof HttpException) return null;
    const { status, statusCode } = detailsOf(error);
    if (typeof status === 'number') return status;
    if (typeof statusCode === 'number') return statusCode;
    return null;
}

function problemOfStatus(status: number): GoalCheckProblem | null {
    if (status === 401 || status === 403) return 'keyRefused';
    if (status === 404 || status === 410) return 'numberMissing';
    if (status >= 500) return 'notReachable';
    return null;
}

function problemOfOne(error: unknown): GoalCheckProblem | null {
    if (error instanceof BudgetExceededException) return 'capReached';
    if (error instanceof NoProviderError) return 'notConnected';
    if (error instanceof ProviderNotFoundError) return 'notConnected';
    const { code } = detailsOf(error);
    const named = typeof code === 'string' ? PROBLEM_BY_CODE[code] : undefined;
    if (named) return named;
    const status = sourceStatusOf(error);
    if (status !== null) return problemOfStatus(status);
    // The plugins use this code without a status when no answer came at all.
    if (code === 'http_error') return 'notReachable';
    return null;
}

/** What a failed read of a Goal's number tells the person. */
export function goalCheckProblemOf(error: unknown): GoalCheckProblem {
    let current: unknown = error;
    for (let depth = 0; depth < MAX_CAUSES; depth += 1) {
        const problem = problemOfOne(current);
        if (problem) return problem;
        const { cause } = detailsOf(current);
        if (cause === undefined || cause === null) break;
        current = cause;
    }
    return 'noAnswer';
}

export function goalCheckSentence(problem: GoalCheckProblem): string {
    return SENTENCES[problem];
}
