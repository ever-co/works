'use server';

import { redirect, unstable_rethrow } from 'next/navigation';
import type { RecordListView } from '@ever-works/contracts';
import { pauseAgentAction, resumeAgentAction } from '@/app/actions/agents';
import { pauseMissionAction, resumeMissionAction } from '@/app/actions/dashboard/missions';
import { workAPI } from '@/lib/api';
import { agentsAPI } from '@/lib/api/agents';
import { missionsAPI } from '@/lib/api/missions';
import { tasksAPI } from '@/lib/api/tasks';
import type { Work } from '@/lib/api/work';
import { getAuthFromCookie } from '@/lib/auth';
import { ROUTES } from '@/lib/constants';
import type {
    PaletteTarget,
    PaletteTargetKind,
    PaletteTargetPage,
} from '@/lib/palette/command-targets';
import { canManageSchedule } from '@/lib/permissions';

/** The most records one read of the API returns for every kind. */
const TARGETS_PER_READ = 100;
const MAX_SEARCH_LENGTH = 128;
/** The API refuses a longer search for Agents. */
const MAX_AGENT_SEARCH_LENGTH = 80;

/** Returned as data, not thrown: Next.js redacts Server Action error messages in production. */
type Refusal = { ok: false; message: string | null };
export type PaletteTargetsAnswer = { ok: true; page: PaletteTargetPage } | Refusal;
export type PaletteChangeAnswer = { ok: true } | Refusal;

function toRefusal(error: unknown): Refusal {
    unstable_rethrow(error);
    const message = error instanceof Error ? error.message : null;
    return { ok: false, message };
}

/** What one read of the API returned, and whether that is everything that fits. */
interface RecordPage<T> {
    records: T[];
    isComplete: boolean;
}

interface CountedAnswer<T> {
    data: T[];
    meta: { total: number };
}

/** The API may leave rows out of a full page, so only its count tells whether there are more. */
function fromCountedAnswer<T>({ data, meta }: CountedAnswer<T>): RecordPage<T> {
    return { records: data, isComplete: meta.total <= data.length };
}

interface OwnedRecord<T> {
    record: T;
    isMine: boolean;
}

/**
 * The person's own records, then those of colleagues they may read but not change. A failed read
 * of the second part leaves the own records usable, and the list says that some are not shown.
 */
async function readOwnAndShared<T extends { id: string }>(
    read: (view: RecordListView) => Promise<RecordPage<T>>,
): Promise<RecordPage<OwnedRecord<T>>> {
    const [own, readable] = await Promise.all([
        read('mine'),
        read('organization').catch((error): RecordPage<T> => {
            unstable_rethrow(error);
            return { records: [], isComplete: false };
        }),
    ]);
    const ownIds = new Set(own.records.map((record) => record.id));
    const shared = readable.records.filter((record) => !ownIds.has(record.id));
    return {
        records: [
            ...own.records.map((record) => ({ record, isMine: true })),
            ...shared.map((record) => ({ record, isMine: false })),
        ],
        isComplete: own.isComplete && readable.isComplete,
    };
}

async function readAgents(words?: string): Promise<PaletteTargetPage> {
    const search = words?.slice(0, MAX_AGENT_SEARCH_LENGTH);
    const { records, isComplete } = await readOwnAndShared(async (view) => {
        const answer = await agentsAPI.list({ view, search, limit: TARGETS_PER_READ });
        return fromCountedAnswer(answer);
    });
    const targets = records.map(({ record, isMine }): PaletteTarget => ({
        kind: 'agent',
        id: record.id,
        name: record.name,
        detail: record.title ?? null,
        status: record.status,
        canChange: isMine,
    }));
    return { targets, isComplete };
}

async function readMissions(search?: string): Promise<PaletteTargetPage> {
    const { records, isComplete } = await readOwnAndShared(async (view) => {
        const missions = await missionsAPI.list({ view, search, limit: TARGETS_PER_READ });
        return { records: missions, isComplete: missions.length < TARGETS_PER_READ };
    });
    const targets = records.map(({ record, isMine }): PaletteTarget => ({
        kind: 'mission',
        id: record.id,
        name: record.title,
        detail: null,
        status: record.status,
        canChange: isMine,
    }));
    return { targets, isComplete };
}

async function readTasks(search?: string): Promise<PaletteTargetPage> {
    const { records, isComplete } = await readOwnAndShared(async (view) => {
        const answer = await tasksAPI.list({ view, search, limit: TARGETS_PER_READ });
        return fromCountedAnswer(answer);
    });
    const targets = records.map(({ record, isMine }): PaletteTarget => ({
        kind: 'task',
        id: record.id,
        name: record.title,
        detail: record.slug ?? null,
        status: record.status,
        canChange: isMine,
    }));
    return { targets, isComplete };
}

/** Without a role in the answer, the API is the one that refuses. */
function mayRunSchedule(work: Work): boolean {
    if (!work.userRole) return true;
    return canManageSchedule(work.userRole);
}

async function readWorks(search?: string): Promise<PaletteTargetPage> {
    const { works } = await workAPI.getAll({ search, limit: TARGETS_PER_READ });
    const targets = works.map((work): PaletteTarget => ({
        kind: 'work',
        id: work.id,
        name: work.name,
        detail: work.slug,
        status: work.scheduledStatus ?? null,
        canChange: mayRunSchedule(work),
        isWorkPaused: Boolean(work.pausedAt),
    }));
    return { targets, isComplete: works.length < TARGETS_PER_READ };
}

const TARGET_READERS: Record<PaletteTargetKind, (search?: string) => Promise<PaletteTargetPage>> = {
    agent: readAgents,
    mission: readMissions,
    task: readTasks,
    work: readWorks,
};

/** The records a command of the search box can act on, newest first. Read-only. */
export async function listPaletteTargetsAction(
    kind: PaletteTargetKind,
    query = '',
): Promise<PaletteTargetsAnswer> {
    const user = await getAuthFromCookie();
    if (!user) redirect(ROUTES.AUTH_LOGIN);

    const search = query.trim().slice(0, MAX_SEARCH_LENGTH) || undefined;
    try {
        const page = await TARGET_READERS[kind](search);
        return { ok: true, page };
    } catch (error) {
        return toRefusal(error);
    }
}

async function answerOfChange(change: Promise<unknown>): Promise<PaletteChangeAnswer> {
    try {
        await change;
        return { ok: true };
    } catch (error) {
        return toRefusal(error);
    }
}

export async function pauseAgentFromPaletteAction(id: string): Promise<PaletteChangeAnswer> {
    return answerOfChange(pauseAgentAction(id));
}

export async function resumeAgentFromPaletteAction(id: string): Promise<PaletteChangeAnswer> {
    return answerOfChange(resumeAgentAction(id));
}

export async function pauseMissionFromPaletteAction(id: string): Promise<PaletteChangeAnswer> {
    return answerOfChange(pauseMissionAction(id));
}

export async function resumeMissionFromPaletteAction(id: string): Promise<PaletteChangeAnswer> {
    return answerOfChange(resumeMissionAction(id));
}
