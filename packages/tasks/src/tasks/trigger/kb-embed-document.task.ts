import { randomUUID } from 'node:crypto';
import { logger, task } from '@trigger.dev/sdk';
import type { KbEmbedDocumentPayload, KnowledgeBaseJobs } from '@ever-works/agent/tasks';
import { KNOWLEDGE_BASE_JOBS } from '../../trigger/worker/modules/trigger-internal.module';
import { TenantRuntimeBindingResolverService } from '../../trigger/worker/services/tenant-runtime-binding-resolver.service';
import { watchBackgroundCall } from '../../trigger/worker/utils/watch-background-call.utils';
import { withWorkerContext } from '../../trigger/worker/utils/worker-context.utils';

/** The job runtime's hard ceiling for this task, in seconds. */
const MAX_DURATION_SECONDS = 600;

/** How long before that ceiling the task stops watching: one last ask takes up to 45 s. */
const WATCH_MARGIN_MS = 60_000;

/**
 * EW-641 Phase 2/a row 29b2b: async KB embedding task.
 *
 * Picks up `{ workId, documentId }` and asks the API to embed that document
 * (`KnowledgeBaseEmbedService`). The worker owns no database: the text, the
 * chunks and the vectors stay in the API, and only the two ids cross the
 * internal channel. A long embedding outlasts one request there, so the task
 * asks how it stands until it is settled (`watchBackgroundCall`).
 *
 * A retry pays nothing for a text that is stored already. Two saves of the
 * same document never embed at the same time, the API holds a lock per document.
 *
 * What a retry cannot change is acked with `{ status: 'skipped', reason }`:
 * the reasons of `KbEmbedSkipReason`, and
 *
 *  - `credentials-drained` (EW-742 P3.2 T22): the `(providerId,
 *    credentialVersion)` pair stamped at enqueue time no longer matches the
 *    current tenant overlay (rotated past). The next save picks the document
 *    up against the new credentials.
 *
 * Everything else fails the run, so Trigger.dev's retry and backoff apply. The
 * stored chunks stay as they are until a new embedding lands.
 */
export const kbEmbedDocumentTask = task<'kb-embed-document', KbEmbedDocumentPayload>({
    id: 'kb-embed-document',
    // Typical KB docs (low-hundreds chunks max) finish in seconds.
    maxDuration: MAX_DURATION_SECONDS,
    // Up to 4 documents are embedded at a time.
    queue: {
        name: 'kb-embed',
        concurrencyLimit: 4,
    },
    run: async (payload) => {
        const watchUntil = Date.now() + MAX_DURATION_SECONDS * 1000 - WATCH_MARGIN_MS;
        const { workId, documentId } = payload;

        return withWorkerContext('KbEmbedDocument', async (appContext) => {
            // 'no-binding', 'resolved' and 'error' all go on with the instance's
            // default credentials, as before the tenant overlays.
            const binding = await appContext
                .get(TenantRuntimeBindingResolverService)
                .resolveForWork(payload, workId);
            if (binding.status === 'drained') {
                logger.warn('kb-embed-document: credentials drained, skipping run', {
                    workId,
                    documentId,
                    providerId: binding.providerId,
                    credentialVersion: binding.credentialVersion,
                    tenantId: binding.tenantId,
                });
                return { status: 'skipped', reason: 'credentials-drained', workId, documentId };
            }

            const jobs = appContext.get<KnowledgeBaseJobs>(KNOWLEDGE_BASE_JOBS);
            const callId = randomUUID();
            const outcome = await watchBackgroundCall(
                () => jobs.embedDocument(workId, documentId, callId),
                watchUntil,
            );
            logger.info('kb-embed-document: settled', { workId, documentId, ...outcome });
            return { ...outcome, workId, documentId };
        });
    },
});
