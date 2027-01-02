'use client';

import { useEffect, useState } from 'react';
import type { SkillBinding, SkillBindingTargetType } from '@/lib/api/skills';
import { loadBindingTargetOptionsAction } from '@/app/actions/skills';

/** The target types the bindings point at with an id, in a stable order. */
function boundTargetTypes(bindings: readonly SkillBinding[]): SkillBindingTargetType[] {
    const types = new Set<SkillBindingTargetType>();
    for (const binding of bindings) {
        if (binding.targetId) types.add(binding.targetType);
    }
    return [...types].sort();
}

/**
 * The names the target picker offers, by target id, for the target types the bindings use:
 * only targets the person can already pick. A target missing from them keeps its short id.
 */
export function useBindingTargetNames(bindings: readonly SkillBinding[]): Map<string, string> {
    const typesKey = boundTargetTypes(bindings).join(',');
    const [names, setNames] = useState<Map<string, string>>(() => new Map());

    useEffect(() => {
        if (typesKey.length === 0) return;
        const types = typesKey.split(',') as SkillBindingTargetType[];
        let cancelled = false;
        void (async () => {
            const lists = await Promise.allSettled(
                types.map((type) => loadBindingTargetOptionsAction(type)),
            );
            const next = new Map<string, string>();
            for (const list of lists) {
                if (list.status !== 'fulfilled') continue;
                for (const option of list.value) next.set(option.id, option.label);
            }
            if (!cancelled) setNames(next);
        })();
        return () => {
            cancelled = true;
        };
    }, [typesKey]);

    return names;
}
