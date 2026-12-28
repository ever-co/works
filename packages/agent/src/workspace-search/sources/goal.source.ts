import { Goal } from '../../entities/goal.entity';
import type { WorkspaceSearchSourceDefinition } from '../workspace-search.types';
import { applyOwnerAccess } from './run-source';

/** Goals, matched on title. An archived Goal stays out, as it does in the Goals list. */
export const goalSource: WorkspaceSearchSourceDefinition<Goal> = {
    kind: 'goal',
    entity: Goal,
    alias: 'goal',
    titleColumn: 'title',
    applyAccess: (qb, scope) => {
        applyOwnerAccess(qb, 'goal', scope);
        qb.andWhere('goal.archivedAt IS NULL');
    },
    toCandidate: (row) => ({
        kind: 'goal',
        sourceId: row.id,
        title: row.title,
        identifier: null,
        secondary: [],
        subtitle: null,
        statusLabel: row.status ?? null,
        destination: `/goals/${row.id}`,
        updatedAt: row.updatedAt ?? null,
    }),
};
