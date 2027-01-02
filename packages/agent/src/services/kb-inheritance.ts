import { KB_INHERITANCE_MODES, type KbInheritanceSettings } from '@ever-works/contracts';
import {
    KB_ORG_INHERITABLE_CLASSES,
    type KbDocumentClass,
    type KbInheritanceMode,
    type WorkKbConfig,
} from '../entities/kb-types';

export type KbInheritanceModes = KbInheritanceSettings['modes'];

/** Whose documents a Work reads next to its own, and of which classes. */
export interface KbInheritance {
    /** The organization of the Work's own row; `null` when it has none. */
    readonly organizationId: string | null;
    readonly modes: KbInheritanceModes;
}

function storedMode(mode: unknown): KbInheritanceMode {
    return KB_INHERITANCE_MODES.find((known) => known === mode) ?? 'inherit';
}

/** What is stored for the Work; a class without a stored mode inherits. */
export function inheritanceModesOf(config: WorkKbConfig | null | undefined): KbInheritanceModes {
    const stored = config?.inheritance;
    return {
        legal: storedMode(stored?.legal),
        style: storedMode(stored?.style),
        seo: storedMode(stored?.seo),
    };
}

/**
 * The inheritance of a Work. Without an organization there is nothing to choose and no screen to
 * choose it on, so a mode stored before the Work left one has no effect.
 */
export function inheritanceOf(
    work: { organizationId?: string | null; kbConfig?: WorkKbConfig | null } | null | undefined,
): KbInheritance {
    const organizationId = work?.organizationId ?? null;
    const config = organizationId ? work?.kbConfig : null;
    return { organizationId, modes: inheritanceModesOf(config) };
}

function modeOf(
    { modes }: KbInheritance,
    documentClass: KbDocumentClass,
): KbInheritanceMode | undefined {
    const byClass: Partial<Record<KbDocumentClass, KbInheritanceMode>> = modes;
    return byClass[documentClass];
}

/** Whether the organization's documents of the class count for the Work. */
export function inheritsClass(inheritance: KbInheritance, documentClass: KbDocumentClass): boolean {
    return modeOf(inheritance, documentClass) === 'inherit';
}

/** The classes no prompt of the Work carries, not even with the Work's own documents. */
export function disabledClasses(inheritance: KbInheritance): KbDocumentClass[] {
    return KB_ORG_INHERITABLE_CLASSES.filter(
        (documentClass) => modeOf(inheritance, documentClass) === 'disabled',
    );
}
