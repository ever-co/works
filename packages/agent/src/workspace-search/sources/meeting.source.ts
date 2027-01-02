import { Meeting } from '../../entities/meeting.entity';
import type { WorkspaceSearchSourceDefinition } from '../workspace-search.types';
import { applyOwnerOrganizationAccess } from './run-source';

/** Exact in every time zone, and it tells apart the meetings of one weekly series. */
function startLabel(startedAt: Date): string {
    const instant = startedAt.toISOString();
    return `${instant.slice(0, 10)} ${instant.slice(11, 16)} UTC`;
}

/** Meetings, matched on title and summary. The transcript is never searched. */
export const meetingSource: WorkspaceSearchSourceDefinition<Meeting> = {
    kind: 'meeting',
    entity: Meeting,
    alias: 'meeting',
    titleColumn: 'title',
    secondaryColumns: ['summary'],
    // A meeting keeps no last-changed time: the latest meeting comes first, as on the Meetings page.
    updatedAtColumn: 'startedAt',
    applyAccess: (qb, scope) => applyOwnerOrganizationAccess(qb, 'meeting', scope),
    toCandidate: (row) => ({
        kind: 'meeting',
        sourceId: row.id,
        title: row.title,
        identifier: null,
        secondary: [row.summary ?? ''],
        subtitle: startLabel(row.startedAt),
        statusLabel: null,
        destination: `/meetings/${row.id}`,
        updatedAt: row.startedAt,
    }),
};
