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

/** Error.message is non-enumerable. Inspect it alongside attached provider data. */
export function ordinaryChatError(error: unknown): unknown {
    return hasDisplayOnlyContext([error, error instanceof Error ? error.message : undefined])
        ? new DisplayOnlyContextException()
        : error;
}

/** Inspect the original body before whitelisting can discard a protected tool result. */
@Injectable()
export class OrdinaryChatGuard implements CanActivate {
    canActivate(context: ExecutionContext) {
        requireOrdinaryChat(context.switchToHttp().getRequest<{ body?: unknown }>().body);
        return true;
    }
}
