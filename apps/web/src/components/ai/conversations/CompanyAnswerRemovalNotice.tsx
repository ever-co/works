'use client';

import { DISPLAY_ONLY_CONTEXT } from '@ever-works/contracts';
import { useTranslations } from 'next-intl';

const reasons = ['access', 'projects', 'tasks', 'documents', 'messages', 'employees'] as const;

export interface CompanyAnswerRemoval {
    readonly handling: typeof DISPLAY_ONLY_CONTEXT;
    readonly removed: (typeof reasons)[number];
}

function removalReason(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    if (Reflect.ownKeys(value).length !== 2) return;
    const marker = Object.getOwnPropertyDescriptor(value, 'handling');
    const code = Object.getOwnPropertyDescriptor(value, 'removed');
    if (!marker?.enumerable || !code?.enumerable) return;
    if (marker.value !== DISPLAY_ONLY_CONTEXT) return;
    return reasons.find((reason) => reason === code.value);
}

/**
 * For an owner-authorized retained answer read only. The host must clear any
 * previous content before checking access and unmount on identity changes.
 * A transient consultation, failed read or event cannot establish removal.
 */
export function CompanyAnswerRemovalNotice({ notice }: { notice: CompanyAnswerRemoval }) {
    const t = useTranslations('organizations.settings.companySi.removed');
    const reason = removalReason(notice);
    if (!reason) return null;
    return (
        <p role="status" className="text-sm text-text-secondary dark:text-text-secondary-dark">
            {t(reason)}
        </p>
    );
}
