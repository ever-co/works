'use client';

import { useTranslations } from 'next-intl';

/** Where the label of each value lives under `dashboard.workDetail.kb`. */
const LABEL_GROUPS = {
    type: 'classes',
    source: 'sidePanel.sources',
    status: 'status',
} as const;

export type KbValueKind = keyof typeof LABEL_GROUPS;

/**
 * The label a Knowledge Base document's type, source or status has in the page's language.
 * A value this version has no label for is shown as it comes.
 */
export function useKbValueLabel(): (kind: KbValueKind, value: string) => string {
    const t = useTranslations('dashboard.workDetail.kb');

    return (kind, value) => {
        const key = `${LABEL_GROUPS[kind]}.${value}`;
        if (!t.has(key)) {
            return value;
        }
        return t(key);
    };
}
