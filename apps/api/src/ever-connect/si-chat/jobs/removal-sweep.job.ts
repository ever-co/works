import { type ChatMember, denied, identifier } from '../result-policy';
import type { ProtectedResults } from '../protected-results';

type Organization = Pick<ChatMember, 'tenantId' | 'organizationId'>;

/** Invoked by the host after commit. Event payloads can request a recheck, never grant access. */
export class RemovalSweepJob {
    constructor(private readonly results: ProtectedResults) {}

    sendChoicesChanged(scope: Organization) {
        return this.results.sweep(
            { tenantId: scope.tenantId, organizationId: scope.organizationId },
            'changed',
        );
    }

    tieEnded(scope: Organization) {
        return this.sendChoicesChanged(scope);
    }

    memberLeft(member: ChatMember) {
        if (!identifier(member.userId)) return Promise.reject(denied());
        return this.results.sweep(member, 'changed');
    }

    catchUp(scope: Organization) {
        return this.results.sweep(
            { tenantId: scope.tenantId, organizationId: scope.organizationId },
            'due',
        );
    }
}
