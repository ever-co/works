import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThan, Not, type Repository } from 'typeorm';
import {
    ContextFileRevision,
    type ContextFileTargetType,
} from '../../entities/context-file-revision.entity';

/** The file whose versions are read or written. */
export interface ContextFileTarget {
    targetType: ContextFileTargetType;
    targetId: string;
    fileKey: string;
}

const SUMMARY_COLUMNS = [
    'id',
    'targetType',
    'targetId',
    'fileKey',
    'characters',
    'contentHash',
    'authorKind',
    'authorUserId',
    'authorAgentId',
    'startedAt',
    'savedAt',
] as const satisfies ReadonlyArray<keyof ContextFileRevision>;

/** A version without its text, for lists. */
export type ContextFileRevisionSummary = Pick<
    ContextFileRevision,
    (typeof SUMMARY_COLUMNS)[number]
>;

export interface ContextFileRevisionPage {
    rows: ContextFileRevisionSummary[];
    total: number;
}

/** Most rows one save removes. A longer tail goes with the next saves. */
const PRUNE_BATCH = 100;

/**
 * Rows of `context_file_revisions`. Whether the caller may see the file is checked by the service
 * that owns it (`AgentFileService`), before it comes here.
 */
@Injectable()
export class ContextFileRevisionRepository {
    constructor(
        @InjectRepository(ContextFileRevision)
        private readonly repository: Repository<ContextFileRevision>,
    ) {}

    async findNewest(target: ContextFileTarget): Promise<ContextFileRevision | null> {
        return this.repository.findOne({ where: { ...target }, order: { savedAt: 'DESC' } });
    }

    /** The newest version that holds exactly this text. */
    async findNewestIdWithText(
        target: ContextFileTarget,
        contentHash: string,
    ): Promise<string | null> {
        const row = await this.repository.findOne({
            select: ['id'],
            where: { ...target, contentHash },
            order: { savedAt: 'DESC' },
        });
        return row?.id ?? null;
    }

    async findOne(target: ContextFileTarget, id: string): Promise<ContextFileRevision | null> {
        return this.repository.findOne({ where: { ...target, id } });
    }

    async list(
        target: ContextFileTarget,
        page: { limit: number; offset: number },
    ): Promise<ContextFileRevisionPage> {
        const [rows, total] = await this.repository.findAndCount({
            select: [...SUMMARY_COLUMNS],
            where: { ...target },
            order: { savedAt: 'DESC' },
            take: page.limit,
            skip: page.offset,
        });
        return { rows, total };
    }

    async insert(row: Omit<ContextFileRevision, 'id' | 'agent'>): Promise<void> {
        await this.repository.save(this.repository.create(row));
    }

    /** Put a later text of the same writing session into its version. */
    async replaceText(
        id: string,
        next: Pick<ContextFileRevision, 'body' | 'characters' | 'contentHash' | 'savedAt'>,
    ): Promise<void> {
        await this.repository.update({ id }, next);
    }

    /** Remove the versions that are neither among the newest `keep` nor saved after `keepAfter`. */
    async prune(target: ContextFileTarget, keep: number, keepAfter: Date): Promise<number> {
        const newest = await this.repository.find({
            select: ['id'],
            where: { ...target },
            order: { savedAt: 'DESC' },
            take: keep,
        });
        if (newest.length < keep) return 0;
        // Read first, delete by id: a delete does not turn a date into the stored milliseconds.
        const outdated = await this.repository.find({
            select: ['id'],
            where: {
                ...target,
                id: Not(In(newest.map((row) => row.id))),
                savedAt: LessThan(keepAfter),
            },
            order: { savedAt: 'ASC' },
            take: PRUNE_BATCH,
        });
        if (outdated.length === 0) return 0;
        const ids = outdated.map((row) => row.id);
        await this.repository.delete({ id: In(ids) });
        return ids.length;
    }
}
