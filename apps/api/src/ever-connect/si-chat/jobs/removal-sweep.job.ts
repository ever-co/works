import { type ChatMember, denied, identifier } from '../result-policy';
import type { CatchUpCursor, ProtectedResults, SweepCursor } from '../protected-results';

type Organization = Pick<ChatMember, 'tenantId' | 'organizationId'>;

/** Invoked by the host after commit. Event payloads can request a recheck, never grant access. */
export class RemovalSweepJob {
    constructor(private readonly results: ProtectedResults) {}

    sendChoicesChanged(scope: Organization, next?: SweepCursor) {
        return this.results.sweep(
            { tenantId: scope.tenantId, organizationId: scope.organizationId },
            'changed',
            next,
        );
    }

    tieEnded(scope: Organization, next?: SweepCursor) {
        return this.sendChoicesChanged(scope, next);
    }

    memberLeft(member: ChatMember, next?: SweepCursor) {
        if (!identifier(member.userId)) return Promise.reject(denied());
        return this.results.sweep(member, 'changed', next);
    }

    catchUp(scope: Organization, next?: SweepCursor) {
        return this.results.sweep(
            { tenantId: scope.tenantId, organizationId: scope.organizationId },
            'due',
            next,
        );
    }

    /** Internal periodic pass. No event, request or active tie list determines its scope. */
    catchUpAll(next?: CatchUpCursor) {
        return this.results.catchUpAll(next);
    }
}
