import { ForbiddenException, Logger, NotFoundException } from '@nestjs/common';
import { formatStoredActivitySummary } from '../activity-log/activity-log-summary';
import type { ActivityLog } from '../entities/activity-log.entity';
import { ActivityActionType } from '../entities/activity-log.types';
import { neutralizeUntrustedLine } from '../utils/untrusted-content';
import type { AgentToolDescriptor } from './agent-tool.service';
import { ownWorkOf, type OwnWorkRun, type OwnWorkWords } from './own-work-run';

export const WORK_ACTIVITY_READER = 'WORK_ACTIVITY_READER';

export type WorkActivityRow = Pick<
    ActivityLog,
    'actionType' | 'status' | 'summary' | 'details' | 'createdAt'
>;

export interface WorkActivityQuery {
    workId: string;
    /** The person the run belongs to. */
    userId: string;
    actionTypes: ActivityActionType[];
    since?: Date;
    limit: number;
}

/**
 * How `getActivity` reaches the activity log. Bound by the API. It checks on every call that the
 * person may view the Work, and throws when they may not.
 */
export interface WorkActivityReader {
    listWorkActivity(query: WorkActivityQuery): Promise<WorkActivityRow[]>;
}

/**
 * What happens to the Work itself, which every member sees on its Activity tab. Rows that tell
 * something about a person stay out, also of the owner's own Agent: invitations and registrations
 * (they name an email address), sign-ins, conversations, the inbox, memories and accounts. So do
 * the rows of Tasks, since a member may not see another member's Task. A new type stays out until
 * it is added here.
 */
export const AGENT_VISIBLE_ACTIVITY_TYPES: ActivityActionType[] = [
    ActivityActionType.GENERATION,
    ActivityActionType.COMPARISON_GENERATION,
    ActivityActionType.IMPORT,
    ActivityActionType.EXPORT,
    ActivityActionType.DEPLOYMENT,
    ActivityActionType.WORK_CREATED,
    ActivityActionType.WORK_UPDATED,
    ActivityActionType.ITEM_ADDED,
    ActivityActionType.ITEM_UPDATED,
    ActivityActionType.ITEM_REMOVED,
    ActivityActionType.SCHEDULE_CREATED,
    ActivityActionType.SCHEDULE_UPDATED,
    ActivityActionType.SCHEDULE_DELETED,
    ActivityActionType.SCHEDULE_EXECUTED,
    ActivityActionType.SETTINGS_UPDATED,
    ActivityActionType.WEBSITE_SETTINGS_UPDATED,
    ActivityActionType.PROMPTS_UPDATED,
    ActivityActionType.WORKS_CONFIG_SYNC,
    ActivityActionType.COMMUNITY_PR_MERGED,
    ActivityActionType.DATA_SYNC_SUCCESS,
    ActivityActionType.DATA_SYNC_SKIPPED,
    ActivityActionType.DATA_SYNC_FAILED,
    ActivityActionType.KB_DOCUMENT_CREATED,
    ActivityActionType.KB_DOCUMENT_UPDATED,
    ActivityActionType.KB_DOCUMENT_DELETED,
    ActivityActionType.KB_DOCUMENT_ARCHIVED,
    ActivityActionType.KB_DOCUMENT_UNARCHIVED,
    ActivityActionType.KB_DOCUMENT_RESTORED,
];

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_TEXT_CHARS = 300;

export interface GetActivityArgs {
    since?: string;
    limit?: number;
}

export interface ActivityAnswer {
    message: string;
    entries: Array<{ at: string; type: string; status: string; text: string }>;
}

const logger = new Logger('getActivity');

const WORDS: OwnWorkWords = {
    nothingThere: 'is no activity to read',
    readsNothing: 'reads no activity',
    notRead: 'activity of your Work was not read',
};

function boundedLimit(limit: unknown): number {
    if (typeof limit !== 'number' || !Number.isFinite(limit)) return DEFAULT_LIMIT;
    return Math.min(Math.max(Math.trunc(limit), 1), MAX_LIMIT);
}

function describeRow(row: WorkActivityRow): ActivityAnswer['entries'][number] {
    return {
        at: row.createdAt.toISOString(),
        type: row.actionType,
        status: row.status,
        text: neutralizeUntrustedLine(formatStoredActivitySummary(row), {
            maxChars: MAX_TEXT_CHARS,
        }),
    };
}

function describeAnswer(rows: WorkActivityRow[], since: Date | undefined): ActivityAnswer {
    let period = '';
    if (since) period = ` since ${since.toISOString()}`;

    let found = `The newest entries of this Work${period}.`;
    if (rows.length === 0) found = `Nothing is recorded for this Work${period}.`;
    return {
        message: `${found} Tasks and entries about people are not included.`,
        entries: rows.map(describeRow),
    };
}

function describeFailure(error: unknown): string {
    const hasNoAccess = error instanceof ForbiddenException || error instanceof NotFoundException;
    if (hasNoAccess) {
        return 'The person this run belongs to has no access to this Work, so nothing was read.';
    }
    return 'The activity could not be read just now. This does not mean that nothing happened.';
}

/** Reads the last entries of the Activity tab of the Agent's own Work. */
export function createGetActivityTool(
    reader: WorkActivityReader | undefined,
    run: OwnWorkRun,
): AgentToolDescriptor<GetActivityArgs, ActivityAnswer> {
    const { userId } = run;
    return {
        name: 'getActivity',
        description:
            'Read the last entries of the activity log of the Work you belong to: generations, imports, exports, deployments, changes of items, settings, schedules and documents. Newest first. Useful when you need to look up what happened.',
        parameters: {
            type: 'object',
            properties: {
                since: {
                    type: 'string',
                    description:
                        'Only entries from this moment on, as an ISO date like 2026-12-24T09:00:00Z. Leave it out to get the last ones, however old.',
                },
                limit: {
                    type: 'integer',
                    description: `Most entries to return. ${DEFAULT_LIMIT} when left out, ${MAX_LIMIT} at most.`,
                },
            },
            required: [],
        },
        invoke: async (args) => {
            const { workId, refusal } = ownWorkOf(run, WORDS);
            if (refusal !== null) return { error: refusal };
            if (!reader) {
                return { error: 'The activity log is not connected here, so nothing was read.' };
            }
            let since: Date | undefined;
            if (args?.since) {
                since = new Date(args.since);
                const isDate = !Number.isNaN(since.getTime());
                if (!isDate) {
                    return { error: '"since" must be an ISO date like 2026-12-24T09:00:00Z.' };
                }
            }
            try {
                const rows = await reader.listWorkActivity({
                    workId,
                    userId,
                    actionTypes: AGENT_VISIBLE_ACTIVITY_TYPES,
                    since,
                    limit: boundedLimit(args?.limit),
                });
                return describeAnswer(rows, since);
            } catch (error) {
                const reason = error instanceof Error ? error.message : String(error);
                logger.warn(`Reading the activity of Work ${workId} failed: ${reason}`);
                return { error: describeFailure(error) };
            }
        },
    };
}
