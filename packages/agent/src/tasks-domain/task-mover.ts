import type { TaskNotificationContext } from './task-notification.service';
import type { TransitionOptions } from './task-transition.service';

/** Who made a move, for the notices about it. */
export type TaskMover = Pick<
    TaskNotificationContext,
    'actorUserId' | 'actorAgentId' | 'isByAgent' | 'isAutomatic'
>;

/**
 * A move is somebody's only when its caller says whose: `TasksService` for a person, the Agent's
 * own tool and the end of its run for an Agent. Whoever calls the state machine directly is a
 * rule or the platform. The platform moves a Task as an Agent too, to give it its status back
 * after a block and when its pull request was merged.
 */
export function taskMoverOf(opts: TransitionOptions): TaskMover {
    const isRestored = opts.automaticRestore === true;
    const isMerged = opts.livePullRequestHeadSha !== undefined;
    if (opts.byPlatform === true || isRestored || isMerged) return { isAutomatic: true };
    if (opts.actorType === 'agent') {
        if (opts.actorAgentId) return { actorAgentId: opts.actorAgentId };
        return { isByAgent: true };
    }
    if (opts.actorUserId) return { actorUserId: opts.actorUserId };
    return { isAutomatic: true };
}
