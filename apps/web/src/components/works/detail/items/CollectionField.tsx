'use client';

import { useTranslations } from 'next-intl';
import { Select } from '@/components/ui/select';
import type { Collection } from '@/lib/api/types-only';
import { useItemsContext } from './ItemsContext';

type CollectionFieldProps = {
    /** Id of the collection the item is in, empty for none. */
    value: string;
    onChange: (collection: string) => void;
    isPending: boolean;
};

/** A file edited by hand can hold a number, or nothing, where the id of a collection belongs. */
function comparableId(id: unknown): string {
    return String(id ?? '')
        .trim()
        .toLowerCase();
}

function isSameId(left: unknown, right: unknown): boolean {
    return comparableId(left) === comparableId(right);
}

/** The collections to choose from. One the item is in stays a choice after the Work lost it. */
function choicesFor(collections: readonly Collection[], value: string): Collection[] {
    const withId = collections.filter((collection) => !isSameId(collection.id, ''));
    const isKnown = withId.some((collection) => isSameId(collection.id, value));
    if (value === '' || isKnown) {
        return withId;
    }
    return [...withId, { id: value, name: value }];
}

/** The collection of an item. A Work without collections has nothing to choose, so it shows nothing. */
export function CollectionField({ value, onChange, isPending }: CollectionFieldProps) {
    const t = useTranslations('dashboard.workDetail.items.collectionField');
    const { collections = [] } = useItemsContext();

    if (collections.length === 0) {
        return null;
    }
    const choices = choicesFor(collections, value);
    const chosen = choices.find((collection) => isSameId(collection.id, value));

    return (
        <div className="space-y-2">
            <p className="text-sm font-medium text-text dark:text-text-dark">{t('label')}</p>
            <Select
                value={String(chosen?.id ?? '')}
                onValueChange={onChange}
                disabled={isPending}
                aria-label={t('label')}
            >
                <option value="">{t('none')}</option>
                {choices.map((collection) => (
                    <option key={collection.id} value={collection.id}>
                        {collection.name}
                    </option>
                ))}
            </Select>
        </div>
    );
}
