import { BadRequestException } from '@nestjs/common';
import type { KbContextBundleData } from '@ever-works/contracts';
import type { KnowledgeBaseService } from '@ever-works/agent/services';

type ContextOptions = NonNullable<Parameters<KnowledgeBaseService['resolveContext']>[1]>;
type RunContextOptions = Pick<ContextOptions, 'query' | 'documentIds'>;

/**
 * The `KnowledgeBaseService` remote target: the documents a worker-run generation reads, and nothing
 * else of the service.
 *
 * `resolveContext` checks no access. The worker names the Work it generates, which it loaded through
 * `works/:id/context` for the run's user, and every document is looked up within that Work and the
 * organization its own row names. A lookup without a Work id would match the documents of every Work,
 * so it is refused here.
 */
export function knowledgeBaseRemoteFacade(service: KnowledgeBaseService) {
    return {
        resolveContext: async (
            workId: string,
            options?: RunContextOptions,
        ): Promise<KbContextBundleData> => {
            const namesAWork = typeof workId === 'string' && workId.length > 0;
            if (!namesAWork) throw new BadRequestException('Missing workId');

            const bundle = await service.resolveContext(workId, {
                query: options?.query,
                documentIds: options?.documentIds,
            });
            return {
                alwaysInjected: bundle.alwaysInjected,
                decisions: bundle.decisions,
                queryRetrieved: bundle.queryRetrieved,
            };
        },
    };
}
