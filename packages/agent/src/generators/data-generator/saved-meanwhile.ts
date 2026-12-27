import { isDeepStrictEqual } from 'node:util';
import type { Identifiable, ItemData } from '@ever-works/contracts';
import type { IDataConfig } from './data-repository';
import { slugOfItem } from './item-slugs';

/**
 * A generation reads a Work's data, asks the AI for minutes and then writes. What somebody saved in
 * between is what differs between that first reading (`before`) and the copy as it stands when the
 * run writes (`now`). It wins over what the run wants to write.
 */

/** The parts of an item another service keeps up to date; a run takes them over as they are now. */
const CARRIED_OVER = ['health', 'source_validation', 'relations'];

/** The settings a run writes for itself, on top of what is there. */
const SETTINGS_OF_THE_RUN = ['version', 'metadata'];

/** The keys of the entries somebody added, changed or deleted. */
function savedKeys(before: Map<string, unknown>, now: Map<string, unknown>): Set<string> {
    const keys = [...before.keys(), ...now.keys()];
    return new Set(keys.filter((key) => !isDeepStrictEqual(before.get(key), now.get(key))));
}

function without(value: object, keys: readonly string[]): Record<string, unknown> {
    return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
}

/** A list somebody broke by hand reads as empty: a recreate is there to repair it. */
function byId<T extends Identifiable>(entries: readonly T[] | null): Map<string, T> {
    const list = Array.isArray(entries) ? entries : [];
    const readable = list.filter((entry: T | null) => Boolean(entry));
    return new Map(readable.map((entry: T) => [entry.id, entry]));
}

/** `written` with the entries as somebody saved them, those they added, and without those they deleted. */
export function keepSavedEntries<T extends Identifiable>(
    written: readonly T[],
    before: readonly T[],
    now: readonly T[],
): T[] {
    const current = byId(now);
    const saved = savedKeys(byId(before), current);
    const kept = byId(written);
    for (const id of saved) {
        const entry = current.get(id);
        if (entry) {
            kept.set(id, entry);
        } else {
            kept.delete(id);
        }
    }
    return [...kept.values()];
}

/** The slugs of the items somebody added, changed or deleted. */
export function savedItemSlugs(before: readonly ItemData[], now: readonly ItemData[]): Set<string> {
    const bySlug = (items: readonly ItemData[]) =>
        new Map(items.map((item) => [slugOfItem(item), without(item, CARRIED_OVER)]));
    return savedKeys(bySlug(before), bySlug(now));
}

/** `written` with the settings as somebody saved them, and without those they took out. */
export function keepSavedSettings(
    written: IDataConfig,
    before: IDataConfig,
    now: IDataConfig,
): IDataConfig {
    const settings = (config: IDataConfig) =>
        new Map(Object.entries(without(config, SETTINGS_OF_THE_RUN)));
    const current = settings(now);
    const saved = savedKeys(settings(before), current);
    const kept = new Map(Object.entries(written));
    for (const key of saved) {
        if (current.has(key)) {
            kept.set(key, current.get(key));
        } else {
            kept.delete(key);
        }
    }
    return Object.fromEntries(kept) as IDataConfig;
}
