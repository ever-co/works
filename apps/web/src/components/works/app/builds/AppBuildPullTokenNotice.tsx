import { useFormatter, useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import { appBuildPullTokenExpiry, type AppBuildsPullAccess } from '@/lib/works/app-builds.shared';

/** The id of the pull token form, for the notice at the top of the Builds tab. */
export const APP_BUILD_PULL_TOKEN_FORM_ID = 'app-build-pull-token-form';

export interface AppBuildPullTokenNoticeProps {
    pullAccess: AppBuildsPullAccess | null;
    /** The time of the page read, so the server and the browser say the same. */
    now: number;
    /** Where a new token is entered. Left out beside the field itself and for a viewer. */
    formHref?: string;
}

/**
 * APW-05 FR-51: the pull token expires within 14 days, or already has. After the date the token is
 * never used again (`AppBuildPullTokenReader`), so a private image can't be downloaded.
 * Renders nothing while there is nothing to do.
 */
export function AppBuildPullTokenNotice({
    pullAccess,
    now,
    formHref,
}: AppBuildPullTokenNoticeProps) {
    const t = useTranslations('dashboard.workDetail.builds.pullToken');
    const format = useFormatter();
    const expiry = appBuildPullTokenExpiry(pullAccess, now);
    if (!expiry) return null;

    const expired = expiry.state === 'expired';
    const date = format.dateTime(expiry.expiresAt, { dateStyle: 'medium' });

    return (
        <p
            data-testid="app-build-pull-token-notice"
            data-state={expiry.state}
            className={cn(
                'rounded-md border px-3 py-2 text-sm',
                expired
                    ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/50 dark:bg-red-950/20 dark:text-red-200'
                    : 'border-amber-300/60 bg-amber-50 text-amber-900 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200',
            )}
        >
            {t(expiry.state, { date })}
            {formHref && (
                <a href={formHref} className="ms-2 font-medium underline">
                    {t('addNew')}
                </a>
            )}
        </p>
    );
}
