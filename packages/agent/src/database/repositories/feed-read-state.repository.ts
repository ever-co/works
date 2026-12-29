import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { FeedReadState, feedReadScopeKey } from '../../entities/feed-read-state.entity';
import type { OwnershipScope } from '../ownership-scope';
import type { ActivityFeedRowPosition } from './activity-log.repository';

/**
 * AW-04 — persistence for `feed_read_state`.
 *
 * Every method takes the scope explicitly: a read that forgot which
 * Organization it was in would report another one's unseen count.
 */
@Injectable()
export class FeedReadStateRepository {
    constructor(
        @InjectRepository(FeedReadState)
        private readonly repository: Repository<FeedReadState>,
    ) {}

    async find(userId: string, scope: OwnershipScope): Promise<FeedReadState | null> {
        return this.repository.findOne({ where: { userId, scopeKey: feedReadScopeKey(scope) } });
    }

    /**
     * Move the mark up to `position`, creating it on the first visit, and note
     * the visit. An older position notes the visit and leaves the mark alone.
     */
    async advance(
        userId: string,
        scope: OwnershipScope,
        position: ActivityFeedRowPosition,
        visitedAt: Date,
    ): Promise<void> {
        const existing = await this.find(userId, scope);
        const state = existing ?? (await this.create(userId, scope, position, visitedAt));
        await this.repository.update({ id: state.id }, { lastVisitedAt: visitedAt });
        await this.moveForward(state.id, position);
    }

    async noteVisit(userId: string, scope: OwnershipScope, visitedAt: Date): Promise<void> {
        await this.repository.update(
            { userId, scopeKey: feedReadScopeKey(scope) },
            { lastVisitedAt: visitedAt },
        );
    }

    async dismissAwaySummary(
        userId: string,
        scope: OwnershipScope,
        dismissedAt: Date,
    ): Promise<void> {
        await this.repository.update(
            { userId, scopeKey: feedReadScopeKey(scope) },
            { awaySummaryDismissedAt: dismissedAt },
        );
    }

    /**
     * Each update names the older marks it may replace, so whichever of two
     * tabs' requests lands last, the mark never moves backwards.
     */
    private async moveForward(id: string, position: ActivityFeedRowPosition): Promise<void> {
        const mark = {
            lastSeenAt: position.at,
            lastSeenKey: position.createdAt,
            lastSeenActivityId: position.id,
        };
        const moved = await this.repository.update(
            { id, lastSeenKey: LessThan(position.createdAt) },
            mark,
        );
        if (moved.affected) return;
        await this.repository.update(
            {
                id,
                lastSeenKey: position.createdAt,
                lastSeenActivityId: LessThan(position.id),
            },
            mark,
        );
    }

    /** Two tabs may both open the feed first; the unique index lets one insert win. */
    private async create(
        userId: string,
        scope: OwnershipScope,
        position: ActivityFeedRowPosition,
        visitedAt: Date,
    ): Promise<FeedReadState> {
        const state = this.repository.create({
            userId,
            tenantId: scope.tenantId,
            organizationId: scope.organizationId,
            scopeKey: feedReadScopeKey(scope),
            lastSeenAt: position.at,
            lastSeenKey: position.createdAt,
            lastSeenActivityId: position.id,
            lastVisitedAt: visitedAt,
        });
        try {
            return await this.repository.save(state);
        } catch (error) {
            const winner = await this.find(userId, scope);
            if (winner) return winner;
            throw error;
        }
    }
}
