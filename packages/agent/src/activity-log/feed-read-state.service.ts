import { Injectable } from '@nestjs/common';
import {
    FEED_HISTORY_DAYS,
    FEED_UNSEEN_COUNT_MAX,
    type FeedSeenDto,
    type FeedSeenRequestDto,
} from '@ever-works/contracts';
import type { OwnershipScope } from '../database/ownership-scope';
import {
    ActivityLogRepository,
    type ActivityFeedRowPosition,
} from '../database/repositories/activity-log.repository';
import { FeedReadStateRepository } from '../database/repositories/feed-read-state.repository';
import type { FeedReadState } from '../entities/feed-read-state.entity';
import { isUuid } from './feed-actor';
import { PERSON_ACTION_TYPES } from './feed.service';

export type FeedSeenRequest = FeedSeenRequestDto;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Nothing is new to a person who never opened the feed. */
const NEVER_OPENED: FeedSeenDto = { unseenCount: 0, lastSeenAt: null, lastSeenEntryId: null };

/**
 * Live Feed — how far a person has seen it (spec FR-21, FR-24, FR-25, FR-27).
 *
 * The owner and the scope come from the authenticated request, as for every
 * feed read, so a mark can only ever name the caller's own records.
 */
@Injectable()
export class FeedReadStateService {
    constructor(
        private readonly states: FeedReadStateRepository,
        private readonly activityLogs: ActivityLogRepository,
    ) {}

    async getSeen(
        userId: string,
        ownershipScope: OwnershipScope,
        now: Date = new Date(),
    ): Promise<FeedSeenDto> {
        const state = await this.states.find(userId, ownershipScope);
        if (!state) return NEVER_OPENED;
        const unseenCount = await this.countUnseen(userId, ownershipScope, state, now);
        return {
            unseenCount,
            lastSeenAt: new Date(state.lastSeenAt).toISOString(),
            lastSeenEntryId: state.lastSeenActivityId,
        };
    }

    /**
     * Move the mark up to the named entry or moment. Never backwards: an older
     * point, or a record this person cannot see, succeeds and moves nothing.
     */
    async markSeen(
        userId: string,
        ownershipScope: OwnershipScope,
        request: FeedSeenRequest,
        now: Date = new Date(),
    ): Promise<FeedSeenDto> {
        const position = await this.findPosition(userId, ownershipScope, request);
        if (position) {
            await this.states.advance(userId, ownershipScope, position, now);
        } else {
            await this.states.noteVisit(userId, ownershipScope, now);
        }
        return this.getSeen(userId, ownershipScope, now);
    }

    async dismissAwaySummary(
        userId: string,
        ownershipScope: OwnershipScope,
        now: Date = new Date(),
    ): Promise<void> {
        await this.states.dismissAwaySummary(userId, ownershipScope, now);
    }

    private async findPosition(
        userId: string,
        ownershipScope: OwnershipScope,
        request: FeedSeenRequest,
    ): Promise<ActivityFeedRowPosition | null> {
        const { upToActivityId, upToCreatedAt } = request;
        if (upToActivityId) {
            if (!isUuid(upToActivityId)) return null;
            return this.activityLogs.findFeedPosition(userId, ownershipScope, {
                activityId: upToActivityId,
            });
        }
        const notAfter = new Date(upToCreatedAt ?? '');
        if (Number.isNaN(notAfter.getTime())) return null;
        return this.activityLogs.findFeedPosition(userId, ownershipScope, { notAfter });
    }

    private countUnseen(
        userId: string,
        ownershipScope: OwnershipScope,
        state: FeedReadState,
        now: Date,
    ): Promise<number> {
        return this.activityLogs.countFeedRows(
            {
                userId,
                newerThan: { createdAt: state.lastSeenKey, id: state.lastSeenActivityId },
                exceptPersonActionTypes: PERSON_ACTION_TYPES,
                since: new Date(now.getTime() - FEED_HISTORY_DAYS * DAY_MS),
                limit: FEED_UNSEEN_COUNT_MAX,
            },
            ownershipScope,
        );
    }
}
