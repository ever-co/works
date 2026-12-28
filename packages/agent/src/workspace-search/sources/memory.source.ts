import { MemoryFact } from '../../entities/memory-fact.entity';
import type { WorkspaceSearchSourceDefinition } from '../workspace-search.types';
import { applyOwnerAccess } from './run-source';

/** Saved facts, matched on their text. Proposed and forgotten facts stay out. */
export const memorySource: WorkspaceSearchSourceDefinition<MemoryFact> = {
    kind: 'memory',
    entity: MemoryFact,
    alias: 'fact',
    titleColumn: 'body',
    // A fact is a sentence of up to 500 characters: almost any few letters occur in it in order.
    fuzzyTitle: false,
    applyAccess: (qb, scope) => {
        applyOwnerAccess(qb, 'fact', scope);
        qb.andWhere('fact.status = :wsFactStatus', { wsFactStatus: 'active' });
    },
    toCandidate: (row) => ({
        kind: 'memory',
        sourceId: row.id,
        title: row.body,
        identifier: null,
        secondary: [],
        subtitle: null,
        statusLabel: null,
        destination: `/memory?fact=${row.id}`,
        updatedAt: row.updatedAt ?? null,
    }),
};
