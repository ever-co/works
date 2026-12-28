import { logger, task } from '@trigger.dev/sdk';
import { runSkillCaptureJob, type SkillCapturePayload } from '@ever-works/agent/tasks';
import { SkillCaptureService } from '@ever-works/agent/skills';
import { withWorkerContext } from '../../trigger/worker/utils/worker-context.utils';
import { TriggerInternalModule } from '../../trigger/worker/modules/trigger-internal.module';

/**
 * AW-08: draft a Skill from a finished run.
 *
 * Enqueued by `SkillCaptureService.start` when a person saves a run as a
 * Skill. The service itself lives in the API, where the AI provider plugins
 * are loaded, so this worker only calls `draftFromRun()` over the internal RPC
 * channel. One such call may last 45 seconds and a draft 90, so the API
 * answers `running` early and the job looks again until the draft is there.
 *
 * Idempotent: the consumer claims the placeholder row before it asks the
 * model, and only an untouched placeholder is ever written.
 *
 * The id stays a literal here (Trigger.dev indexes it at module load);
 * `skill-capture-task.spec.ts` pins it equal to `SKILL_CAPTURE_JOB_ID`.
 */
export const skillCaptureFromRunTask = task<'skill-capture-from-run', SkillCapturePayload>({
    id: 'skill-capture-from-run',
    // Eight looks of about half a minute each (`SKILL_CAPTURE_JOB_LOOKS_MAX`).
    maxDuration: 300,
    queue: {
        name: 'skill-capture-from-run',
        concurrencyLimit: 4,
    },
    retry: {
        maxAttempts: 2,
    },
    run: async (payload) =>
        withWorkerContext(
            'SkillCaptureFromRun',
            async (appContext) => {
                const service = appContext.get(SkillCaptureService);
                const result = await runSkillCaptureJob(payload, service);
                logger.info('skill-capture-from-run finished', {
                    skillId: payload?.skillId,
                    status: result.status,
                });
                return result;
            },
            TriggerInternalModule,
        ),
});
