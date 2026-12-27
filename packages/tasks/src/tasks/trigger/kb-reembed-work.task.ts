import { randomUUID } from 'node:crypto';
import { logger, task } from '@trigger.dev/sdk';
import type { KbReembedWorkPayload, KnowledgeBaseJobs } from '@ever-works/agent/tasks';
import { KNOWLEDGE_BASE_JOBS } from '../../trigger/worker/modules/trigger-internal.module';
import { TenantRuntimeBindingResolverService } from '../../trigger/worker/services/tenant-runtime-binding-resolver.service';
import { watchBackgroundCall } from '../../trigger/worker/utils/watch-background-call.utils';
import { withWorkerContext } from '../../trigger/worker/utils/worker-context.utils';

/** The job runtime's hard ceiling for this task, in seconds. */
const MAX_DURATION_SECONDS = 1800;

/** How long before that ceiling the task stops watching: one last ask takes up to 45 s. */
const WATCH_MARGIN_MS = 60_000;

/**
 * EW-642 D7 — on-demand re-embed sweep for a single Work.
 *
 * Fired (NOT scheduled) when the platform detects that the embedding
 * model — or its dimensionality — has flipped for a Work and the
 * existing chunks need to be re-embedded against the new model so
 * retrieval doesn't run against a mixed vector space.
 *
 * The canonical dispatcher is the pgvector plugin's settings-change
 * hook (see the TODO marker left in
 * `packages/plugins/pgvector/src/pgvector.plugin.ts` — the wiring
 * lands in a small follow-up slice). Other vector-store plugins that
 * own their model setting are expected to dispatch the same payload
 * shape.
 *
 * Why on-demand and not a cron sweep? The trigger event ("embedding
 * model just flipped") is a deliberate operator action, and the
 * activity-log + workbench banner UX wants the sweep observable
 * from the moment of the flip — not on an undefined cron lag. A
 * companion reconciliation cron (slice 5) catches drift from missed
 * dispatch events.
 *
 * The sweep runs in the API (`KnowledgeBaseReembedService`), which holds the
 * documents and the vector stores. The task hands over the Work and the models
 * and watches it (`watchBackgroundCall`).
 *
 * `maxDuration: 1800` — 30 minutes. KBs can be big and the embed
 * batch is one network round-trip per document. Concurrency is keyed
 * on `workId` via the dispatcher (the service serialises per-Work
 * inside one run already; cross-Work parallelism is bounded by the
 * default queue's concurrency limit).
 *
 * Retries: Trigger.dev's default exponential backoff. A transient
 * embedder 429 / 5xx gets retried; the service's `KB_REEMBED_FAILED`
 * activity event is the durable signal even when the underlying error
 * is recoverable.
 */
export const kbReembedWorkTask = task<'kb-reembed-work', KbReembedWorkPayload>({
    id: 'kb-reembed-work',
    maxDuration: MAX_DURATION_SECONDS,
    run: async (payload) => {
        const watchUntil = Date.now() + MAX_DURATION_SECONDS * 1000 - WATCH_MARGIN_MS;

        return withWorkerContext('KbReembedWork', async (appContext) => {
            // EW-742 P3.2 T22 — see kb-embed-document.task.ts for the
            // pattern. The kb-reembed-work sweep is idempotent at the
            // (work, model-pair) grain (the service already skips
            // coordinate rows already on `newModel`), so a drained
            // skip-and-ack is safe — the operator can re-fire the
            // model flip from the pgvector settings UI against fresh
            // credentials, or the reconciliation cron (slice 5)
            // catches the drift.
            const binding = await appContext
                .get(TenantRuntimeBindingResolverService)
                .resolveForWork(payload, payload.workId);
            if (binding.status === 'drained') {
                logger.warn('kb-reembed-work: credentials drained, skipping run', {
                    workId: payload.workId,
                    previousModel: payload.previousModel,
                    newModel: payload.newModel,
                    providerId: binding.providerId,
                    credentialVersion: binding.credentialVersion,
                    tenantId: binding.tenantId,
                });
                return {
                    status: 'skipped' as const,
                    reason: 'credentials-drained' as const,
                    workId: payload.workId,
                };
            }

            const jobs = appContext.get<KnowledgeBaseJobs>(KNOWLEDGE_BASE_JOBS);
            const callId = randomUUID();
            const { workId, previousModel, newModel, newDims } = payload;
            logger.info('kb-reembed-work starting', {
                workId: payload.workId,
                previousModel: payload.previousModel,
                newModel: payload.newModel,
                newDims: payload.newDims,
            });
            const result = await watchBackgroundCall(
                () => jobs.reembedWork(workId, { previousModel, newModel, newDims }, callId),
                watchUntil,
            );
            if (result.skippedReason) {
                return {
                    status: 'skipped' as const,
                    reason: result.skippedReason,
                    workId: payload.workId,
                };
            }
            return {
                status: 'completed' as const,
                workId: result.workId,
                documentsReembedded: result.documentsReembedded,
                documentsSkipped: result.documentsSkipped,
                chunksReembedded: result.chunksReembedded,
                fromModel: result.fromModel,
                toModel: result.toModel,
                durationMs: result.durationMs,
            };
        });
    },
});
