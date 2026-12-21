import {
    ForbiddenException,
    Injectable,
    type CanActivate,
    type ExecutionContext,
} from '@nestjs/common';
import { hasDisplayOnlyContext } from '@ever-works/contracts';

export class DisplayOnlyContextException extends ForbiddenException {
    constructor() {
        super('This reply can only be viewed in its original panel.');
    }
}

export function requireOrdinaryChat(value: unknown): void {
    if (hasDisplayOnlyContext(value)) {
        throw new DisplayOnlyContextException();
    }
}

/** Standard Error messages and causes are non-enumerable. Inspect the chain once. */
export function ordinaryChatError(error: unknown): unknown {
    const fields = [error];
    const seen = new Set<Error>();
    let current = error;
    while (current instanceof Error && !seen.has(current)) {
        seen.add(current);
        fields.push(current.message, current.cause);
        current = current.cause;
    }
    return hasDisplayOnlyContext(fields) ? new DisplayOnlyContextException() : error;
}

/** Inspect the original body before whitelisting can discard a protected tool result. */
@Injectable()
export class OrdinaryChatGuard implements CanActivate {
    canActivate(context: ExecutionContext) {
        requireOrdinaryChat(context.switchToHttp().getRequest<{ body?: unknown }>().body);
        return true;
    }
}
