import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';

/** Under the fields of a new Agent: what it takes from the plan. */
export function FreeSeatsHint({ id, freeSeats }: { id: string; freeSeats: number }) {
    const t = useTranslations('dashboard.agentsPage.newDialog');
    return (
        <p id={id} className="mt-2 text-xs text-text-muted dark:text-text-muted-dark">
            {t('freeSeats', { count: freeSeats })}
        </p>
    );
}

/** On every step, so that nobody fills in a form that will be refused. */
export function NoFreeSeatsNotice() {
    const t = useTranslations('dashboard.agentsPage.newDialog');
    return (
        <p
            data-testid="new-agent-no-free-seats"
            className="mb-4 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-xs text-text dark:text-text-dark"
        >
            {t.rich('noFreeSeats', {
                billing: (chunks) => (
                    <Link href={ROUTES.DASHBOARD_SETTINGS_BILLING} className="underline">
                        {chunks}
                    </Link>
                ),
            })}
        </p>
    );
}
