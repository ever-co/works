import { logger, schedules } from '@trigger.dev/sdk';
import { TaskRecurrenceDispatcherService } from '@ever-works/agent/tasks-domain';
import { withWorkerContext } from '../../trigger/worker/utils/worker-context.utils';
import { TriggerInternalModule } from '../../trigger/worker/modules/trigger-internal.module';

/**
 * A literal, read at module load where Trigger.dev indexes it.
 * `task-stall-sweep.task.spec.ts` pins it equal to the shared `TASK_STALL_SWEEP_CRON`
 * in `@ever-works/contracts` that the API fallback uses.
 */
export const TASK_STALL_SWEEP_CRON = '17 */6 * * *';

/**
 * Task board: every six hours, one notice per Task that stopped moving (in progress, nothing
 * running, no change for two days).
 *
 * The rules live in `TaskRecurrenceDispatcherService.notifyStalled`, called over the internal
 * RPC channel. Installs without Trigger.dev run the same pass from the API
 * (`TaskStallSweepCronService`). The log line is counters only, never a Task title.
 */
export const taskStallSweepTask = schedules.task({
    id: 'task-stall-sweep',
    cron: TASK_STALL_SWEEP_CRON,
    run: async () => {
        return withWorkerContext(
            'TaskStallSweep',
            async (appContext) => {
                const dispatcher = appContext.get(TaskRecurrenceDispatcherService);
                const summary = await dispatcher.notifyStalled();
                if (summary.stalledCount > 0) {
                    logger.info('task.stall.sweep.completed', { ...summary });
                }
                return summary;
            },
            TriggerInternalModule,
        );
    },
});
