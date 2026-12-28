import { BaseEvent } from './base';

/**
 * Items of a Work were saved after the request that asked for it was answered, so nobody waits to
 * drop what the API keeps of the Work's reads.
 */
export class WorkItemsSavedEvent extends BaseEvent {
    static EVENT_NAME = 'work.items.saved';

    constructor(public readonly workId: string) {
        super();
    }
}
