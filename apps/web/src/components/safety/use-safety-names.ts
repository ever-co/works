'use client';

import { useTranslations } from 'next-intl';
import {
    ACTION_CATEGORY_I18N_KEY,
    type ActionCategory,
    type LadderedActionCategory,
    type SafetyRailId,
    type SafetyReasonCode,
    type TrustRung,
} from '@ever-works/contracts';
import { messageKey } from './refusals.shared';

/** The words of the safety screens: how a kind of work, a rung, a rule and a reason are called. */
export function useSafetyNames() {
    const t = useTranslations('dashboard.settings.safety');
    /** The ids come from the contracts as plain text, so the compiler can't match them to a key. */
    const word = (key: string): string => t(key as Parameters<typeof t>[0]);

    return {
        category: (category: ActionCategory): string =>
            word(`category.${ACTION_CATEGORY_I18N_KEY[category]}`),
        categoryHelp: (category: LadderedActionCategory): string =>
            word(`categoryHelp.${ACTION_CATEGORY_I18N_KEY[category]}`),
        rung: (rung: TrustRung): string => t(`rung.${rung}`),
        rungHelp: (rung: TrustRung): string => t(`rungHelp.${rung}`),
        rail: (rail: SafetyRailId): string => word(`rail.${messageKey(rail)}`),
        reason: (reason: SafetyReasonCode): string => word(`reason.${messageKey(reason)}`),
    };
}
