'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { AlertTriangle, PanelTop } from 'lucide-react';
import { loadSiteContent, type SiteContentLoad } from '@/app/actions/dashboard/site-content';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { useWorkPermissions } from '../WorkDetailContext';
import { HomePageForm } from './HomePageForm';

const NOTICE =
    'rounded-lg border border-dashed border-border bg-card/30 p-8 text-center @lg/main:p-12 dark:border-border-dark dark:bg-card-primary-dark/20';

function NothingGenerated({ workId }: { workId: string }) {
    const t = useTranslations('dashboard.workDetail.homePage.empty');
    const { canGenerate } = useWorkPermissions();
    return (
        <div className={NOTICE}>
            <PanelTop
                className="mx-auto h-10 w-10 text-text-muted dark:text-text-muted-dark/60"
                aria-hidden="true"
            />
            <h3 className="mt-4 text-sm font-semibold text-text dark:text-text-dark">
                {t('title')}
            </h3>
            <p className="mt-1 text-sm text-text-secondary dark:text-text-secondary-dark">
                {t('body')}
            </p>
            {canGenerate && (
                <Button asChild className="mt-4">
                    <Link href={ROUTES.DASHBOARD_WORK_GENERATOR(workId)}>{t('generate')}</Link>
                </Button>
            )}
        </div>
    );
}

function LoadFailed({
    message,
    isLoading,
    onRetry,
}: {
    message: string;
    isLoading: boolean;
    onRetry: () => void;
}) {
    const t = useTranslations('dashboard.workDetail.homePage.failed');
    return (
        <div className={NOTICE} role="alert">
            <AlertTriangle className="mx-auto h-10 w-10 text-warning" aria-hidden="true" />
            <h3 className="mt-4 text-sm font-semibold text-text dark:text-text-dark">
                {t('title')}
            </h3>
            <p className="mt-1 text-sm break-words text-text-secondary dark:text-text-secondary-dark">
                {message}
            </p>
            <Button className="mt-4" loading={isLoading} disabled={isLoading} onClick={onRetry}>
                {t('retry')}
            </Button>
        </div>
    );
}

/** The Home page tab: the copy to edit, or what stands in its way. */
export function HomePageEditor({ workId, initial }: { workId: string; initial: SiteContentLoad }) {
    const t = useTranslations('dashboard.workDetail.homePage');
    const { canEdit } = useWorkPermissions();
    const [load, setLoad] = useState(initial);
    const [seen, setSeen] = useState(initial);
    const [isLoading, startLoading] = useTransition();

    // The page is read again when a run ends. If that fails, the form stays: it may hold text
    // that is not saved yet.
    if (initial !== seen) {
        setSeen(initial);
        const isRead = initial.status === 'loaded';
        const isFormShown = load.status === 'loaded';
        if (isRead || !isFormShown) {
            setLoad(initial);
        }
    }

    const retry = () => {
        startLoading(async () => {
            try {
                setLoad(await loadSiteContent(workId));
            } catch {
                // The message on the page stays, and so does its button.
            }
        });
    };

    if (load.status === 'failed') {
        return <LoadFailed message={load.message} isLoading={isLoading} onRetry={retry} />;
    }
    const { content, version } = load.copy;
    if (!content || !version) {
        return <NothingGenerated workId={workId} />;
    }
    return (
        <div className="space-y-4">
            {!canEdit && (
                <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                    {t('readOnly')}
                </p>
            )}
            <HomePageForm workId={workId} copy={{ content, version }} isReadOnly={!canEdit} />
        </div>
    );
}
