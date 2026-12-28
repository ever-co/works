import { INBOX_DECISION_KINDS } from '@ever-works/contracts';
import { InboxItem } from '../../entities/inbox-item.entity';
import type { WorkspaceSearchSourceDefinition } from '../workspace-search.types';
import { applyOwnerOrganizationAccess } from './run-source';

/** My Decisions: the open questions, approvals and escalations, matched on their subject line. */
export const decisionSource: WorkspaceSearchSourceDefinition<InboxItem> = {
    kind: 'decision',
    entity: InboxItem,
    alias: 'item',
    titleColumn: 'title',
    applyAccess: (qb, scope) => {
        applyOwnerOrganizationAccess(qb, 'item', scope);
        qb.andWhere('item.status = :wsDecisionStatus', { wsDecisionStatus: 'open' });
        qb.andWhere('item.kind IN (:...wsDecisionKinds)', {
            wsDecisionKinds: [...INBOX_DECISION_KINDS],
        });
    },
    toCandidate: (row) => ({
        kind: 'decision',
        sourceId: row.id,
        title: row.title,
        identifier: null,
        secondary: [],
        subtitle: null,
        statusLabel: row.kind,
        destination: `/inbox?view=decisions&id=${row.id}`,
        updatedAt: row.updatedAt ?? null,
    }),
};
