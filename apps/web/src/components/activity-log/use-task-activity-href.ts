'use client';

import { useOrganizations } from '@/lib/hooks/use-organizations';
import { useWorkspaceScope } from '@/lib/hooks/use-workspace-scope';
import { taskActivityHref } from './task-activity-link';

/**
 * Where the name of a Task in an Activity row leads from the page showing it, read from the
 * reader's Organizations as the workspace switcher already holds them.
 */
export function useTaskActivityHref(): (
    taskId: string,
    organizationId: string | null | undefined,
) => string | null {
    const { organizations } = useOrganizations();
    const pageScope = useWorkspaceScope();
    return (taskId, organizationId) =>
        taskActivityHref({ taskId, organizationId, organizations, pageScope });
}
