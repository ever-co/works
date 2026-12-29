import {
    BadRequestException,
    ConflictException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { DistributedTaskLockService } from '@ever-works/agent/cache';
import { EventSourcePullService, type BackfillSourceResult } from '@ever-works/agent/ingest';
import {
    SOURCE_BACKFILL_ERROR_CODES,
    type SourceBackfillDays,
    type SourceBackfillResult,
    type SourceBackfillSupport,
} from '@ever-works/contracts';
import type { SourceBackfillDto } from '../dto/source-backfill.dto';

/** A run takes a minute at most. If the server dies in the middle, the next one can begin soon. */
const LOCK_TTL_MS = 3 * 60_000;

function lockKeyOf(userId: string, source: string): string {
    return `source-backfill:${userId}:${source}`;
}

/** The same all day long, so that a page asked for again is recognised as the same one. */
function startOfDayAgo(days: SourceBackfillDays): string {
    const start = new Date();
    start.setUTCDate(start.getUTCDate() - days);
    start.setUTCHours(0, 0, 0, 0);
    return start.toISOString();
}

function toAnswer(run: BackfillSourceResult): SourceBackfillResult {
    const answer: SourceBackfillResult = {
        inserted: run.inserted,
        duplicates: run.duplicates,
        leftOut: run.rejected + run.filtered,
        complete: run.complete,
    };
    if (run.nextCursor) answer.nextCursor = run.nextCursor;
    if (run.stoppedBy) answer.stoppedBy = run.stoppedBy;
    if (run.unreadParts.length > 0) answer.unreadParts = run.unreadParts;
    return answer;
}

/**
 * Brings in older items from a source a person has connected, one run at a time for each person and
 * source. The rules of a run are those of `EventSourcePullService.backfillSource()`.
 */
@Injectable()
export class SourceBackfillService {
    constructor(
        private readonly sources: EventSourcePullService,
        private readonly locks: DistributedTaskLockService,
    ) {}

    async support(userId: string, source: string): Promise<SourceBackfillSupport> {
        const supported = await this.canBackfill(userId, source);
        if (!supported) return { supported, running: false };
        const running = await this.locks.isLocked(lockKeyOf(userId, source));
        return { supported, running };
    }

    async run(
        userId: string,
        source: string,
        { days, cursor }: SourceBackfillDto,
    ): Promise<SourceBackfillResult> {
        const supported = await this.canBackfill(userId, source);
        if (!supported) {
            throw new BadRequestException({
                code: SOURCE_BACKFILL_ERROR_CODES.notSupported,
                message: `"${source}" cannot bring in older items.`,
            });
        }

        const window = { since: startOfDayAgo(days), cursor };
        const { result } = await this.locks.runExclusive(
            lockKeyOf(userId, source),
            () => this.sources.backfillSource(userId, source, window),
            { ttlMs: LOCK_TTL_MS },
        );
        if (!result) {
            throw new ConflictException({
                code: SOURCE_BACKFILL_ERROR_CODES.running,
                message: `Older items of "${source}" are being brought in already.`,
            });
        }
        return toAnswer(result);
    }

    private async canBackfill(userId: string, source: string): Promise<boolean> {
        const ability = await this.sources.backfillAbility(userId, source);
        if (ability === 'not_enabled') {
            throw new NotFoundException({
                code: SOURCE_BACKFILL_ERROR_CODES.notEnabled,
                message: `You have no enabled source "${source}".`,
            });
        }
        return ability === 'supported';
    }
}
