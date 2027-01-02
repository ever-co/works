import type { TenantJobRuntimeProviderId } from '@/lib/api/tenant-job-runtime';

const PROVIDER_LABELS: Record<TenantJobRuntimeProviderId, string> = {
    trigger: 'Trigger.dev',
    temporal: 'Temporal',
    bullmq: 'BullMQ',
    pgboss: 'pg-boss',
    inngest: 'Inngest',
    node: 'Fleet nodes',
};

/**
 * Provider names are product names and stay as they are, except the Fleet nodes, which the page
 * names in its own language.
 */
export function jobRuntimeProviderLabel(
    providerId: TenantJobRuntimeProviderId,
    nodeProviderName: string,
): string {
    if (providerId === 'node') {
        return nodeProviderName;
    }
    return PROVIDER_LABELS[providerId] ?? providerId;
}
