import { NotFoundException } from '@nestjs/common';
import { canConfigureDirectoryChat } from '@ever-works/contracts';
import type { WorkRepository } from '../database/repositories/work.repository';
import type { Work } from '../entities/work.entity';
import type { WorkScope } from './bindings';

export type Directory = WorkScope & { pausedAt?: unknown; configCache?: unknown };
export type Publication = Parameters<WorkRepository['findByIdForAccess']>[1];

export function requireDirectory(work: Work | null) {
    if (!work || !canConfigureDirectoryChat(work.kind, work.websiteTemplateId)) {
        throw new NotFoundException('Directory unavailable.');
    }
    return work;
}

/** Serving callers must supply the expected publication or explicitly request a Work-only read. */
export function deliveryReader(works: Pick<WorkRepository, 'findByIdForAccess'>) {
    return async (id: string, publication: Publication): Promise<Directory | null> =>
        requireDirectory(await works.findByIdForAccess(id, publication));
}
