import type { SkillBinding, SkillBindingTargetType, SkillBindingUse } from '@/lib/api/skills';

/** The targets whose Skills a content run reads. */
const CONTENT_RUN_TARGETS: ReadonlySet<SkillBindingTargetType> = new Set(['tenant', 'work']);

/** One target a Skill is attached to. An older account can hold more than one row for it. */
export interface AttachedPlace {
    /** The row that comes first, with every use any of the rows is switched on for. */
    binding: SkillBinding;
    rows: SkillBinding[];
}

export function isReadByContentRuns(targetType: SkillBindingTargetType): boolean {
    return CONTENT_RUN_TARGETS.has(targetType);
}

function placeOf(rows: SkillBinding[]): AttachedPlace {
    const binding = {
        ...rows[0],
        injectIntoAgent: rows.some((row) => row.injectIntoAgent),
        injectIntoGenerator: rows.some((row) => row.injectIntoGenerator),
    };
    return { binding, rows };
}

/** Each target once, in the order a run applies the Skills. */
export function attachedPlaces(bindings: readonly SkillBinding[]): AttachedPlace[] {
    const byPriority = [...bindings].sort((a, b) => a.priority - b.priority);
    const rowsByTarget = new Map<string, SkillBinding[]>();
    for (const row of byPriority) {
        const target = `${row.targetType}:${row.targetId ?? ''}`;
        const rows = rowsByTarget.get(target) ?? [];
        rows.push(row);
        rowsByTarget.set(target, rows);
    }
    return [...rowsByTarget.values()].map(placeOf);
}

/** Switching off has to reach every row of the place, switching on only the first. */
export function rowIdsForContentUse(place: AttachedPlace, isUsed: boolean): string[] {
    if (isUsed) return [place.binding.id];
    return place.rows.filter((row) => row.injectIntoGenerator).map((row) => row.id);
}

export function withContentUse(
    rows: readonly SkillBinding[],
    ids: readonly string[],
    isUsed: boolean,
): SkillBinding[] {
    return rows.map((row) => {
        if (!ids.includes(row.id)) return row;
        return { ...row, injectIntoGenerator: isUsed };
    });
}

/** The row to remove where a Skill is attached more than once: the last one a run would look at. */
export function extraRow(place: AttachedPlace): SkillBinding {
    return place.rows[place.rows.length - 1];
}

/** What the first row still has to take over before the extra one can go, so that no run changes. */
export function missingUse(place: AttachedPlace): Partial<SkillBindingUse> | null {
    const [first] = place.rows;
    const { injectIntoAgent, injectIntoGenerator } = place.binding;
    const isSameForAgents = first.injectIntoAgent === injectIntoAgent;
    const isSameForContent = first.injectIntoGenerator === injectIntoGenerator;
    if (isSameForAgents && isSameForContent) return null;
    return { injectIntoAgent, injectIntoGenerator };
}

export function withoutExtraRow(
    rows: readonly SkillBinding[],
    place: AttachedPlace,
): SkillBinding[] {
    const extra = extraRow(place);
    const left = rows.filter((row) => row.id !== extra.id);
    return left.map((row) => {
        if (row.id !== place.binding.id) return row;
        return place.binding;
    });
}

/** The rows of one place as they were. What changed at another place meanwhile stays. */
export function withPlaceRestored(
    rows: readonly SkillBinding[],
    place: AttachedPlace,
): SkillBinding[] {
    const ids = place.rows.map((row) => row.id);
    return rows.flatMap((row) => {
        if (row.id === place.binding.id) return place.rows;
        if (ids.includes(row.id)) return [];
        return [row];
    });
}
