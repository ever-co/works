import {
    BeforeInsert,
    Column,
    CreateDateColumn,
    Entity,
    Index,
    JoinColumn,
    ManyToOne,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
} from 'typeorm';
import { PortableDateColumn } from './_types';
import { User } from './user.entity';

/** The scope a mark belongs to, as one never-NULL value a unique index can hold. */
export function feedReadScopeKey(scope: {
    tenantId?: string | null;
    organizationId?: string | null;
}): string {
    return scope.organizationId ?? scope.tenantId ?? 'personal';
}

/**
 * AW-04 — how far one person has seen the Live Feed of one scope.
 *
 * One mark, never a flag per activity record: two tabs and two devices agree
 * without reconciling anything. A row exists only once the person has opened
 * the feed, so nobody's whole history turns into news.
 *
 * `lastSeenKey` is the newest seen record's timestamp as the feed's cursors
 * carry it (the store's own text). `lastSeenAt` is the same moment for
 * display; rounded to milliseconds, it could not tell the record itself from
 * a newer one.
 *
 * `scopeKey` is there because SQL treats NULLs as distinct: a unique index on
 * `(userId, organizationId)` would admit a second personal row.
 */
@Entity({ name: 'feed_read_state' })
@Index('uq_feed_read_state_user_scope', ['userId', 'scopeKey'], { unique: true })
export class FeedReadState {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'uuid' })
    userId: string;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'userId' })
    user?: User;

    @Column({ type: 'uuid', nullable: true })
    tenantId?: string | null;

    @Column({ type: 'uuid', nullable: true })
    organizationId?: string | null;

    @Column({ type: 'varchar', length: 64 })
    scopeKey: string;

    @PortableDateColumn()
    lastSeenAt: Date;

    @Column({ type: 'varchar', length: 32 })
    lastSeenKey: string;

    @Column({ type: 'uuid' })
    lastSeenActivityId: string;

    /** When the person last had the feed in front of them, whether the mark moved or not. */
    @PortableDateColumn()
    lastVisitedAt: Date;

    /** When the away summary was last dismissed. Counts as being present. */
    @PortableDateColumn({ nullable: true })
    awaySummaryDismissedAt?: Date | null;

    @CreateDateColumn()
    createdAt: Date;

    @UpdateDateColumn()
    updatedAt: Date;

    @BeforeInsert()
    normalizeScopeKey(): void {
        this.scopeKey = feedReadScopeKey(this);
    }
}
