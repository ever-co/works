'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { ItemFieldSetByHand } from '@ever-works/contracts';
import type { ItemData } from '@/lib/api/types-only';

type FieldSetByHandProps = {
    item: ItemData;
    field: ItemFieldSetByHand;
    children: ReactNode;
};

/** A field of an item, with a line under it when a run leaves it alone. */
export function FieldSetByHand({ item, field, children }: FieldSetByHandProps) {
    const t = useTranslations('dashboard.workDetail.items');
    // A file edited by hand can hold anything where the list belongs.
    const listed: unknown = item.edited_fields;
    const isSetByHand = Array.isArray(listed) && listed.includes(field);

    return (
        <div className="empty:hidden">
            {children}
            {isSetByHand && (
                <p className="mt-1.5 text-xs text-text-secondary dark:text-text-secondary-dark">
                    {t('changedByHand')}
                </p>
            )}
        </div>
    );
}

type UpdateAnswer = { item?: { edited_fields?: string[] } };

/** What an update answers about the fields of the item that were changed by hand by now. */
export function fieldsSetByHandIn(answer: UpdateAnswer): Partial<ItemData> {
    const fields = answer.item?.edited_fields;
    if (!fields) {
        return {};
    }
    return { edited_fields: fields };
}
