'use client';

import { useTranslations } from 'next-intl';
import {
    ACTION_CATEGORY_I18N_KEY,
    type ActionCategory,
    type TrustRung,
} from '@ever-works/contracts';

/** The words of the trust ladder: how a kind of work and a rung are called in this language. */
export function useSafetyNames() {
    const t = useTranslations('dashboard.settings.safety');

    return {
        category: (category: ActionCategory): string =>
            t(`category.${ACTION_CATEGORY_I18N_KEY[category]}`),
        categoryHelp: (category: ActionCategory): string =>
            t(`categoryHelp.${ACTION_CATEGORY_I18N_KEY[category]}`),
        rung: (rung: TrustRung): string => t(`rung.${rung}`),
        rungHelp: (rung: TrustRung): string => t(`rungHelp.${rung}`),
    };
}
