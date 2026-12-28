import { SKILL_CAPTURE_RUN_STEP } from '@ever-works/contracts';
import type { AgentRunLog } from '../entities/agent-run-log.entity';
import { scrubRunText } from './skill-capture-scrub';

/** What a Skill is written from: the scrubbed timeline of a run. */
export interface RunTranscript {
    text: string;
    /** Something happened in the run besides a person's message. */
    hasWork: boolean;
}

const LINE_MAX_CHARS = 1_500;
const TRANSCRIPT_MAX_CHARS = 60_000;
const SHORTENED_NOTE = '[the middle of this run is left out]';
const TOOL_NAME_RE = /^[\w.:/-]{1,80}$/;
const PERSON_STEP = 'user-message';

/** How the platform prepares a run. Tells nothing about how the work was done. */
const PREPARATION_STEPS = new Set([
    'ai-dispatch',
    'app-rules',
    'budget',
    'capture-truncated',
    'memory-recall',
    'prompt-assembly',
    'skill-injection',
    'skill-invocation',
    'skills',
    'switch',
    'tools',
]);

type TranscriptLog = Pick<AgentRunLog, 'level' | 'step' | 'message' | 'metadata'>;

/**
 * The run as numbered facts: level, step, tool name and message. Arguments and
 * results of tools are left out, they hold the data of one customer and not
 * the way the work is done.
 */
export function buildRunTranscript(
    logs: readonly TranscriptLog[],
    summary: string | null | undefined,
): RunTranscript {
    const kept = logs.filter(tellsHowTheWorkWent);
    const lines = kept.map(transcriptLine).filter((line) => line !== null);
    const hasWork = kept.some((log) => log.step !== PERSON_STEP && log.message.trim() !== '');
    const outcome = scrubRunText(summary ?? '').trim();
    if (outcome) {
        lines.push(`[INFO] summary: ${cut(outcome)}`);
    }
    return { text: fitLines(lines), hasWork };
}

function tellsHowTheWorkWent(log: TranscriptLog): boolean {
    if (log.step === SKILL_CAPTURE_RUN_STEP) return false;
    if (log.level !== 'INFO') return true;
    return !PREPARATION_STEPS.has(log.step);
}

function transcriptLine(log: TranscriptLog): string | null {
    const message = cut(scrubRunText(log.message ?? '').trim());
    if (!message) return null;
    const tool = toolNameOf(log);
    if (tool) return `[${log.level}] ${log.step} (${tool}): ${message}`;
    return `[${log.level}] ${log.step}: ${message}`;
}

function toolNameOf(log: TranscriptLog): string | null {
    const name = log.metadata?.toolName;
    if (typeof name !== 'string') return null;
    return TOOL_NAME_RE.test(name) ? name : null;
}

function cut(value: string): string {
    if (value.length <= LINE_MAX_CHARS) return value;
    return `${value.slice(0, LINE_MAX_CHARS)}…`;
}

/** A long run keeps its beginning and its end: what was asked, and how it ended. */
function fitLines(lines: readonly string[]): string {
    const whole = lines.join('\n');
    if (whole.length <= TRANSCRIPT_MAX_CHARS) return whole;
    const half = TRANSCRIPT_MAX_CHARS / 2;
    const head = takeLines(lines, half);
    const tail = takeLines([...lines].reverse(), half).reverse();
    return [...head, SHORTENED_NOTE, ...tail].join('\n');
}

function takeLines(lines: readonly string[], maxChars: number): string[] {
    const taken: string[] = [];
    let used = 0;
    for (const line of lines) {
        used += line.length + 1;
        if (used > maxChars) break;
        taken.push(line);
    }
    return taken;
}
