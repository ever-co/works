import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { TimestampColumn } from './_types';
import { Agent } from './agent.entity';
import type { ClassToObject } from './types';

/** Which family of context files a version belongs to. Only Agent files write versions today. */
export type ContextFileTargetType = 'workspace' | 'agent';

/**
 * Who wrote a text. `system` is a text nobody was recorded for: it was in the file before versions
 * were kept, or it arrived with an import.
 */
export type ContextFileAuthorKind = 'user' | 'agent' | 'system';

/**
 * One text a context file had (AW-07, FR-38), so a person can go back to yesterday's SOUL.md.
 *
 * Each save writes the text that was SAVED, with its author and its time, so the newest row is
 * usually the text the file has now. Quick saves of one person go into one row while they write;
 * `ContextFileHistoryService` holds that rule and the retention rule.
 */
@Entity({ name: 'context_file_revisions' })
@Index('idx_context_file_revisions_target', ['targetType', 'targetId', 'fileKey', 'savedAt'])
@Index('idx_context_file_revisions_user', ['userId'])
@Index('idx_context_file_revisions_agent', ['agentId'])
export class ContextFileRevision {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    /** The owner of the file. Deleting the account deletes the versions (foreign key in the migration). */
    @Column({ type: 'uuid' })
    userId: string;

    @Column({ type: 'uuid', nullable: true })
    tenantId?: string | null;

    @Column({ type: 'uuid', nullable: true })
    organizationId?: string | null;

    @Column({ type: 'varchar', length: 16 })
    targetType: ContextFileTargetType;

    /** The Agent's id, or the id of the workspace context file. */
    @Column({ type: 'uuid' })
    targetId: string;

    /** Set for the files of an Agent, so its versions go when the Agent is deleted. */
    @Column({ type: 'uuid', nullable: true })
    agentId?: string | null;

    @ManyToOne(() => Agent, { onDelete: 'CASCADE', nullable: true })
    @JoinColumn({ name: 'agentId' })
    agent?: ClassToObject<Agent> | null;

    /** `SOUL.md`, `TOOLS.md`, ... or the slug of a workspace context file. */
    @Column({ type: 'varchar', length: 32 })
    fileKey: string;

    @Column({ type: 'text' })
    body: string;

    @Column({ type: 'int', default: 0 })
    characters: number;

    /** SHA-256 of `body`. Tells whether a text is kept already. */
    @Column({ type: 'varchar', length: 64 })
    contentHash: string;

    @Column({ type: 'varchar', length: 8 })
    authorKind: ContextFileAuthorKind;

    @Column({ type: 'uuid', nullable: true })
    authorUserId?: string | null;

    @Column({ type: 'uuid', nullable: true })
    authorAgentId?: string | null;

    /** The first save that went into this version. */
    @TimestampColumn()
    startedAt: Date;

    /** The last save that went into this version. */
    @TimestampColumn()
    savedAt: Date;
}
