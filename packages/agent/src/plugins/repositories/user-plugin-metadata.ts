import {
    EVENT_SOURCE_FAILURE_METADATA_KEY,
    EVENT_SOURCE_UNREAD_PARTS_METADATA_KEY,
} from '@ever-works/contracts';
import type { Repository } from 'typeorm';
import type { UserPluginEntity } from '../entities/user-plugin.entity';

type Metadata = Record<string, unknown>;

const MAX_ATTEMPTS = 5;

/**
 * Changes the `metadata` of a person's plugin without undoing what somebody else wrote meanwhile.
 *
 * The column is one JSON text that several writers share. The new text is stored only while the old
 * one is still there; otherwise the change is made again on the newer text. `change` returns the
 * metadata it was given when there is nothing to do.
 *
 * Answers the metadata as stored, or `null` when the row is gone.
 */
export async function changeUserPluginMetadata(
    repository: Repository<UserPluginEntity>,
    owner: { userId: string; pluginId: string },
    change: (metadata: Metadata) => Metadata,
): Promise<Metadata | null> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        // Raw, because the comparison below needs the text exactly as it is stored.
        const row = await repository
            .createQueryBuilder('userPlugin')
            .select('userPlugin.id', 'id')
            .addSelect('userPlugin.metadata', 'metadata')
            .where('userPlugin.userId = :userId', { userId: owner.userId })
            .andWhere('userPlugin.pluginId = :pluginId', { pluginId: owner.pluginId })
            .getRawOne<{ id: string; metadata: string }>();
        if (!row) return null;

        const before = JSON.parse(row.metadata) as Metadata;
        const after = change(before);
        if (after === before) return before;

        const result = await repository
            .createQueryBuilder()
            .update()
            .set({ metadata: after })
            .where('id = :id', { id: row.id })
            .andWhere('metadata = :stored', { stored: row.metadata })
            .execute();
        if (result.affected) return after;
    }
    throw new Error(`The metadata of ${owner.pluginId} kept changing, so nothing was stored`);
}

/** What a request may put into `metadata`: the state only the server keeps is left out. */
export function metadataFromRequest(metadata: Metadata): Metadata {
    const fromRequest = { ...metadata };
    delete fromRequest[EVENT_SOURCE_FAILURE_METADATA_KEY];
    delete fromRequest[EVENT_SOURCE_UNREAD_PARTS_METADATA_KEY];
    return fromRequest;
}
