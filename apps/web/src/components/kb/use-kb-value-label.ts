'use client';

import { useTranslations } from 'next-intl';
import type { KbDocumentClass, KbDocumentSource, KbDocumentStatus } from '@ever-works/contracts';

/** Where the label of each value lives under `dashboard.workDetail.kb`. */
const LABEL_GROUPS = {
    type: 'classes',
    source: 'sidePanel.sources',
    status: 'status',
} as const;

export type KbValueKind = keyof typeof LABEL_GROUPS;

type KbValueLabelKey =
    | `classes.${KbDocumentClass}`
    | `sidePanel.sources.${KbDocumentSource}`
    | `status.${KbDocumentStatus}`;

/**
 * The label a Knowledge Base document's type, source or status has in the page's language.
 * A value this version has no label for is shown as it comes.
 */
export function useKbValueLabel() {
    const t = useTranslations('dashboard.workDetail.kb');

    return (kind: KbValueKind, value: string): string => {
        const key = `${LABEL_GROUPS[kind]}.${value}` as KbValueLabelKey;
        if (!t.has(key)) {
            return value;
        }
        return t(key);
    };
}
