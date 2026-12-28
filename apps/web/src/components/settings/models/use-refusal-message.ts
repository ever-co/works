'use client';

import { useTranslations } from 'next-intl';
import type { ModelAccountRefusal } from '@/app/actions/settings/model-accounts';
import { limitCount, refusalText } from './model-accounts.shared';

interface RefusalContext {
    providerName: string;
    accountName: string;
}

/** Says a refusal of the accounts API in the person's language. */
export function useRefusalMessage() {
    const t = useTranslations('dashboard.settings.models');

    return (refusal: ModelAccountRefusal, context: RefusalContext): string => {
        const key = refusalText(refusal);
        const provider = context.providerName;
        switch (key) {
            case 'keyRefused':
                return t('errors.keyRefused', { provider });
            case 'keyNotChecked':
                return t('errors.keyNotChecked', { provider });
            case 'duplicateName':
                return t('errors.duplicateName', { name: context.accountName });
            case 'limitProvider':
                return t('limit.provider', { limit: limitCount('provider'), provider });
            case 'limitWorkspace':
                return t('limit.workspace', { limit: limitCount('workspace') });
            case null:
                return refusal.message || t('errors.generic');
            default:
                return t(`errors.${key}`);
        }
    };
}
