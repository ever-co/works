import { isAppWorkKind, isRepositoryWorkKind, workKindHasRepository } from '@ever-works/contracts';

/**
 * Whether the content of a Work of this kind is generated. A Repository Work and an App Work
 * hold somebody's own code, and a Project has no repository a run could write to.
 */
export function workKindHasGeneration(kind?: string | null): boolean {
    const holdsOwnCode = isRepositoryWorkKind(kind) || isAppWorkKind(kind);
    return workKindHasRepository(kind) && !holdsOwnCode;
}
