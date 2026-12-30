import { isAxiosError } from 'axios';
import chalk from 'chalk';
import type { FleetCliEnvelope, FleetToolErrorBody } from '@ever-works/contracts';
import { requireAuth } from '../commands/auth';
import { FLEET_EXIT, fleetExitFor } from '../commands/fleet/fleet-exit';
import { readFleetCliError } from '../commands/fleet/fleet-output';
import { plainText } from './plain-text';
import { CommandRefusal, printJson, type ScriptOptions } from './script-command';

/**
 * A command that signs in, asks the platform and prints the answer: `works task …`,
 * `works agent …` and their neighbours. The envelope and the exit codes are the ones of
 * `script-command.ts`; a refusal is printed in the words of the platform.
 */
export class PlatformRefusal extends Error {
    constructor(
        readonly body: FleetToolErrorBody,
        readonly exitCode: number,
        /** What the person can type or open next. */
        readonly advice: string | null = null,
    ) {
        super(body.hint);
        this.name = 'PlatformRefusal';
    }
}

interface HttpAnswer {
    status?: number;
    data?: Record<string, unknown>;
}

function answerOf(error: unknown): HttpAnswer | null {
    const answer = (error as { response?: HttpAnswer } | null)?.response;
    return answer ?? null;
}

/** The HTTP status the platform refused with, or null when it never answered. */
export function refusedStatus(error: unknown): number | null {
    return answerOf(error)?.status ?? null;
}

function sentenceOf(error: unknown): string {
    const message = answerOf(error)?.data?.message;
    if (typeof message === 'string') {
        return message;
    }
    return readFleetCliError(error).hint;
}

/** The rest of the refusal, `code` included, so a script can tell two refusals apart. */
function detailsOf(answer: HttpAnswer): Record<string, unknown> {
    const details: Record<string, unknown> = { status: answer.status };
    for (const [field, value] of Object.entries(answer.data ?? {})) {
        const isRepeated = field === 'message' || field === 'error' || field === 'statusCode';
        if (!isRepeated) {
            details[field] = value;
        }
    }
    return details;
}

function readServerRefusal(error: unknown, answer: HttpAnswer): FleetToolErrorBody {
    const body = readFleetCliError(error);
    const isRefusal = answer.status !== undefined && answer.status < 500;
    let code = body.code;
    if (isRefusal && code === 'internal') {
        code = 'operation_failed';
    }
    return { code, hint: sentenceOf(error), details: { ...detailsOf(answer), ...body.details } };
}

/** The request never reached the platform. */
function readNetworkFailure(error: unknown): FleetToolErrorBody | null {
    if (!isAxiosError(error)) {
        return null;
    }
    const reason = error.code ?? error.message;
    return { code: 'unreachable', hint: `The API did not answer (${reason}). Try again.` };
}

/** Any error of a command as one refusal, with the next step when there is one. */
export function toRefusal(error: unknown, advice: string | null = null): PlatformRefusal {
    if (error instanceof PlatformRefusal) {
        return new PlatformRefusal(error.body, error.exitCode, error.advice ?? advice);
    }
    if (error instanceof CommandRefusal) {
        const body = error.toBody();
        return new PlatformRefusal(body, fleetExitFor(body.code), advice);
    }
    const answer = answerOf(error);
    if (answer) {
        // Only the command line itself can be wrong (2). The platform saying no is a failure (1).
        return new PlatformRefusal(readServerRefusal(error, answer), FLEET_EXIT.failed, advice);
    }
    const body = readNetworkFailure(error) ?? readFleetCliError(error);
    return new PlatformRefusal(body, FLEET_EXIT.failed, advice);
}

function stopWith(error: unknown, json: boolean): never {
    const { body, exitCode, advice } = toRefusal(error);
    if (json) {
        const refusal: FleetToolErrorBody = { ...body };
        if (advice) {
            refusal.details = { ...body.details, advice };
        }
        const envelope: FleetCliEnvelope<never> = { ok: false, error: refusal };
        process.stdout.write(`${JSON.stringify(envelope, null, 2)}\n`);
    }
    console.error(chalk.red(`✗ ${plainText(body.hint)}`));
    if (advice) {
        console.error(chalk.gray(advice));
    }
    process.exit(exitCode);
}

/** A part that only the owner may read, or that the platform cannot give right now, stays empty. */
export async function orNull<T>(request: Promise<T>): Promise<T | null> {
    try {
        return await request;
    } catch (error) {
        if (refusedStatus(error) === null) {
            throw error;
        }
        return null;
    }
}

/** Signs in, does the work, prints it for a person or as one JSON object, or says why not. */
export async function runPlatformCommand<T>(
    options: ScriptOptions,
    act: () => Promise<T>,
    print: (data: T) => void,
): Promise<void> {
    const json = Boolean(options.json);
    await requireAuth();
    let data: T;
    try {
        data = await act();
    } catch (error) {
        return stopWith(error, json);
    }
    if (json) {
        printJson(data);
        return;
    }
    print(data);
}
