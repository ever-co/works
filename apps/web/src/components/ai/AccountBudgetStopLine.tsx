'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { AccountBudgetStop } from '@/lib/budgets/account-budget-stop';
import { ROUTES } from '@/lib/constants';
import { formatMoneyCents } from '@/lib/utils/money';

/** Where a person raises the account-wide monthly cap, or allows overage. */
export const ACCOUNT_BUDGETS_HREF = `${ROUTES.DASHBOARD_SETTINGS_WORK_AGENT}#account-budgets`;

/** Says that the account's own monthly cap stopped the chat, and opens the setting that raises it. */
export function AccountBudgetStopLine({ stop }: { stop: AccountBudgetStop }) {
    const t = useTranslations('dashboard.aiChat.accountBudget');
    const locale = useLocale();
    const cap = formatMoneyCents(stop.capCents, stop.currency, locale);

    return (
        <span data-testid="account-budget-stop">
            {t('stopped', { cap })}{' '}
            <Link href={ACCOUNT_BUDGETS_HREF} className="font-medium underline">
                {t('openSetting')}
            </Link>
        </span>
    );
}
