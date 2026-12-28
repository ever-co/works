import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { CacheEntryRepository } from '@ever-works/agent/cache';
import { WorkItemsSavedEvent } from '@ever-works/agent/events';

/**
 * Drops the cached reads of a Work whose items a background run saved. Without it the Items page
 * shows the old items until the copies run out, ten minutes later.
 */
@Injectable()
export class WorkItemsSavedListener {
    private readonly logger = new Logger(WorkItemsSavedListener.name);

    constructor(private readonly cacheEntries: CacheEntryRepository) {}

    @OnEvent(WorkItemsSavedEvent.EVENT_NAME)
    async clearCachedReads(event: WorkItemsSavedEvent): Promise<void> {
        try {
            await this.cacheEntries.typeormAdapter.deleteUnscopedEntriesLike(event.workId);
        } catch (error) {
            this.logger.error(`Cached reads of work ${event.workId} were not cleared: ${error}`);
        }
    }
}
