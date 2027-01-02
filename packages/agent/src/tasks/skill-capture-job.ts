import type { SkillCapturePayload } from './skill-capture.types';

/**
 * AW-08: the runtime-neutral half of the `skill-capture-from-run` job. Each
 * job runtime registers this handler under {@link SKILL_CAPTURE_JOB_ID}, so
 * the behaviour is the same whichever runtime the operator selects.
 */

/** Job id / queue name. Matches the Trigger.dev task id. */
export const SKILL_CAPTURE_JOB_ID = 'skill-capture-from-run';

/** How long the job sleeps between two looks at a draft that is still being written. */
export const SKILL_CAPTURE_JOB_WAIT_MS = 5_000;

/** How many times the job looks before it gives up. */
export const SKILL_CAPTURE_JOB_LOOKS_MAX = 8;

/** What the handler calls: `SkillCaptureService`, or an RPC proxy of it. */
export interface SkillCaptureJobTarget<TResult extends { status: string }> {
    /**
     * Draft the Skill, and answer within the time one internal request may
     * take: `running` when the draft is still being written.
     */
    draftFromRun(payload: SkillCapturePayload): Promise<TResult>;
}

export interface SkillCaptureJobOptions {
    wait?: (ms: number) => Promise<void>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** A queue payload is untrusted input on every runtime: the ids are checked before use. */
export function parseSkillCapturePayload(payload: unknown): SkillCapturePayload {
    const candidate = (payload ?? {}) as Partial<Record<keyof SkillCapturePayload, unknown>>;
    const ids = {
        skillId: assertJobUuid(candidate.skillId, 'payload.skillId'),
        runId: assertJobUuid(candidate.runId, 'payload.runId'),
        userId: assertJobUuid(candidate.userId, 'payload.userId'),
        keepTitle: candidate.keepTitle === true,
    };
    if (typeof candidate.emphasis === 'string') {
        return { ...ids, emphasis: candidate.emphasis };
    }
    return ids;
}

/**
 * Run one `skill-capture-from-run` job. The first call starts the draft; the
 * following ones join it, or take it over when the process that was writing it
 * went away.
 */
export async function runSkillCaptureJob<TResult extends { status: string }>(
    payload: unknown,
    target: SkillCaptureJobTarget<TResult>,
    options: SkillCaptureJobOptions = {},
): Promise<TResult> {
    const parsed = parseSkillCapturePayload(payload);
    const wait = options.wait ?? sleep;
    let result = await target.draftFromRun(parsed);
    for (let look = 1; look < SKILL_CAPTURE_JOB_LOOKS_MAX; look += 1) {
        if (result.status !== 'running') {
            return result;
        }
        await wait(SKILL_CAPTURE_JOB_WAIT_MS);
        result = await target.draftFromRun(parsed);
    }
    return result;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function assertJobUuid(value: unknown, field: string): string {
    if (typeof value !== 'string' || !UUID_RE.test(value)) {
        throw new Error(`Invalid ${field}: expected a UUID.`);
    }
    return value;
}
