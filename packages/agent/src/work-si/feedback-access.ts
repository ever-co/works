import { ConflictException } from '@nestjs/common';
import { IsNull, type EntityManager } from 'typeorm';
import type { Work } from '../entities/work.entity';
import type { WorkMember } from '../entities/work-member.entity';
import type { WorkSiRelease } from '../entities/work-si-release.entity';
import { verified } from './evidence';
import type { Release } from './store';

export interface FeedbackWrite {
    key: string;
    binding: string;
    release: string;
    revision: number;
    workId: string;
    ownerId: string;
    tenantId: string | null;
    organizationId: string | null;
    actor: string;
    membership: Pick<WorkMember, 'id' | 'role'> | null;
}

const changed = () => new ConflictException('Feedback access changed. Refresh the Work.');

function readLock(manager: EntityManager) {
    return manager.connection.options.type === 'postgres'
        ? { lock: { mode: 'pessimistic_read' as const } }
        : {};
}

function readRelease(manifest: string) {
    try {
        const { release, mac } = JSON.parse(manifest) as { release: Release | null; mac: unknown };
        return { release, mac };
    } catch {
        throw changed();
    }
}

function checkRelease(scope: FeedbackWrite, manifest: string) {
    const { release, mac } = readRelease(manifest);
    if (
        !release ||
        release.id !== scope.release ||
        release.scope !== scope.binding ||
        !verified(scope.key, [scope.workId, scope.revision, release], mac)
    )
        throw changed();
}

/** Use current, locked rows on PostgreSQL. SQLite serializes the write against its read snapshot. */
export async function checkFeedbackWrite(
    manager: EntityManager,
    scope: FeedbackWrite,
    ownerOnly: boolean,
) {
    const { workId, ownerId, tenantId, organizationId, actor, membership, revision } = scope;
    const lock = readLock(manager);
    const work = await manager.getRepository<Work>('Work').findOne({
        select: { id: true },
        where: {
            id: workId,
            userId: ownerId,
            tenantId: tenantId ?? IsNull(),
            organizationId: organizationId ?? IsNull(),
            pausedAt: IsNull(),
        },
        ...lock,
    });
    if (!work) throw changed();
    if (actor !== ownerId) {
        if (ownerOnly || !membership) throw changed();
        const member = await manager.getRepository<WorkMember>('WorkMember').findOne({
            select: { id: true },
            where: { workId, userId: actor, id: membership.id, role: membership.role },
            ...lock,
        });
        if (!member) throw changed();
    }
    const head = await manager.getRepository<WorkSiRelease>('WorkSiRelease').findOne({
        select: { manifest: true },
        where: { workId, revision },
        ...lock,
    });
    if (!head) throw changed();
    checkRelease(scope, head.manifest);
}
