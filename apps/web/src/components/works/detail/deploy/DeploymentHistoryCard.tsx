'use client';

import { useEffect, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import {
    AlertCircle,
    CheckCircle2,
    CircleSlash,
    Clock,
    ExternalLink,
    HelpCircle,
    History,
    Loader2,
    RotateCcw,
    type LucideIcon,
} from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { useDateTimeText } from '@/components/ui/show-datetime';
import { cn } from '@/lib/utils/cn';
import { pageIntervalRefresh } from '@/lib/utils';
import { refreshWhenServerAnswers } from '@/lib/utils/refresh-when-server-answers';
import type {
    WebsiteDeploymentResult,
    WebsiteDeploymentView,
} from '@/lib/works/website-deployments';
import { GoBackToDeploymentDialog } from './GoBackToDeploymentDialog';

const ROWS_PER_STEP = 10;
const OPEN_DEPLOYMENT_REFRESH_MS = 30_000;
const OUTLINED_BUTTON = 'border border-border dark:border-border-dark';

const RESULT_LOOKS: Record<WebsiteDeploymentResult, { icon: LucideIcon; color: string }> = {
    online: { icon: CheckCircle2, color: 'text-success' },
    failed: { icon: AlertCircle, color: 'text-danger' },
    timedOut: { icon: Clock, color: 'text-danger' },
    canceled: { icon: CircleSlash, color: 'text-text-muted dark:text-text-muted-dark' },
    inProgress: { icon: Loader2, color: 'text-primary' },
    unknown: { icon: HelpCircle, color: 'text-text-muted dark:text-text-muted-dark' },
};

function useHistoryTexts() {
    return useTranslations('dashboard.workDetail.deploy.history');
}

function HistoryFrame({ children }: { children: React.ReactNode }) {
    const t = useHistoryTexts();

    return (
        <section
            aria-labelledby="deployment-history-title"
            className="rounded-lg bg-surface dark:bg-surface-dark border border-border dark:border-border-dark p-6"
        >
            <div className="flex items-start gap-4">
                <div className="shrink-0 w-10 h-10 rounded-full flex items-center justify-center bg-primary/10 dark:bg-primary-dark/10">
                    <History
                        className="w-5 h-5 text-primary dark:text-primary-dark"
                        aria-hidden="true"
                    />
                </div>
                <div className="flex-1 min-w-0">
                    <h3
                        id="deployment-history-title"
                        className="text-lg font-semibold text-text dark:text-text-dark mb-2"
                    >
                        {t('title')}
                    </h3>
                    <p className="text-text-secondary dark:text-text-secondary-dark mb-2">
                        {t('description')}
                    </p>
                    {children}
                </div>
            </div>
        </section>
    );
}

export function DeploymentHistoryLoading() {
    const t = useHistoryTexts();

    return (
        <HistoryFrame>
            <p
                role="status"
                className="flex items-center gap-2 py-2 text-sm text-text-secondary dark:text-text-secondary-dark"
            >
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                {t('loading')}
            </p>
        </HistoryFrame>
    );
}

function LoadError() {
    const t = useHistoryTexts();
    const router = useRouter();
    const [isReading, startReading] = useTransition();

    const readAgain = () => {
        startReading(() => refreshWhenServerAnswers(() => router.refresh()));
    };

    return (
        <div role="alert" className="space-y-3 py-2">
            <p className="text-sm text-danger">{t('loadFailed')}</p>
            <Button
                size="sm"
                variant="ghost"
                className={OUTLINED_BUTTON}
                onClick={readAgain}
                disabled={isReading}
                loading={isReading}
            >
                {t('tryAgain')}
            </Button>
        </div>
    );
}

function usePlaceText() {
    const t = useHistoryTexts();

    return ({ providerName, place }: WebsiteDeploymentView): string => {
        if (!place) return providerName;
        return t(`places.${place}`, { provider: providerName });
    };
}

function useStartText() {
    const t = useHistoryTexts();

    return ({ startedBy, personName }: WebsiteDeploymentView): string | null => {
        if (!startedBy) return null;
        if (startedBy !== 'person') return t(`starts.${startedBy}`);
        if (!personName) return t('starts.byHand');
        return t('starts.person', { name: personName });
    };
}

interface DeploymentRowProps {
    deployment: WebsiteDeploymentView;
    /** Missing while the website cannot go back to a version. */
    onGoBack?: (deployment: WebsiteDeploymentView) => void;
}

function DeploymentRow({ deployment, onGoBack }: DeploymentRowProps) {
    const t = useHistoryTexts();
    const dateTimeText = useDateTimeText();
    const placeText = usePlaceText();
    const startText = useStartText();

    const { result, note, report, address, createdAt } = deployment;
    const { icon: ResultIcon, color } = RESULT_LOOKS[result];
    const isRunning = result === 'inProgress';
    const facts = [placeText(deployment), startText(deployment)].filter(Boolean);
    const canGoBack = Boolean(onGoBack && deployment.earlierVersion);

    return (
        <li className="flex items-start gap-3 py-3" data-testid="deployment-history-row">
            <ResultIcon
                className={cn('mt-0.5 h-4 w-4 shrink-0', color, isRunning && 'animate-spin')}
                aria-hidden="true"
            />
            <div className="min-w-0 flex-1 space-y-1 text-sm">
                <p className="flex flex-wrap items-baseline gap-x-2">
                    <span className={cn('font-medium', color)}>{t(`results.${result}`)}</span>
                    <time dateTime={createdAt} className="text-text dark:text-text-dark">
                        {dateTimeText(createdAt)}
                    </time>
                </p>
                <p className="wrap-break-word text-text-secondary dark:text-text-secondary-dark">
                    {facts.join(' · ')}
                </p>
                {note && (
                    <p className="text-text-secondary dark:text-text-secondary-dark">
                        {t(`notes.${note}`)}
                    </p>
                )}
                {report && (
                    <p
                        dir="auto"
                        className="whitespace-pre-wrap wrap-anywhere rounded-md bg-surface-secondary px-3 py-2 text-xs text-text-secondary dark:bg-surface-secondary-dark dark:text-text-secondary-dark"
                    >
                        {report}
                    </p>
                )}
                {address && (
                    <a
                        href={address}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-full items-center gap-1.5 text-primary hover:text-primary/80"
                    >
                        <span dir="ltr" className="truncate">
                            {new URL(address).host}
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </a>
                )}
                {canGoBack && (
                    <div>
                        <Button
                            size="sm"
                            variant="ghost"
                            className={cn('mt-1', OUTLINED_BUTTON)}
                            onClick={() => onGoBack?.(deployment)}
                        >
                            <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            {t('goBack.action')}
                        </Button>
                    </div>
                )}
            </div>
        </li>
    );
}

interface DeploymentRowsProps {
    deployments: readonly WebsiteDeploymentView[];
    onGoBack?: (deployment: WebsiteDeploymentView) => void;
}

function DeploymentRows({ deployments, onGoBack }: DeploymentRowsProps) {
    const t = useHistoryTexts();
    const [shownCount, setShownCount] = useState(ROWS_PER_STEP);
    const hasMore = deployments.length > shownCount;

    return (
        <>
            <ol className="divide-y divide-border dark:divide-border-dark">
                {deployments.slice(0, shownCount).map((deployment) => (
                    <DeploymentRow
                        key={deployment.id}
                        deployment={deployment}
                        onGoBack={onGoBack}
                    />
                ))}
            </ol>
            {hasMore && (
                <Button
                    size="sm"
                    variant="ghost"
                    className={cn('mt-3', OUTLINED_BUTTON)}
                    onClick={() => setShownCount((count) => count + ROWS_PER_STEP)}
                >
                    {t('showMore')}
                </Button>
            )}
        </>
    );
}

/** The page reads itself again only in the first minutes of a deployment. A longer one is followed here. */
function useFollowedDeployment(isFollowed: boolean) {
    const router = useRouter();

    useEffect(() => {
        if (!isFollowed) return;
        return pageIntervalRefresh(router, OPEN_DEPLOYMENT_REFRESH_MS, refreshWhenServerAnswers);
    }, [isFollowed, router]);
}

interface DeploymentHistoryCardProps {
    workId: string;
    /** Newest first. `null` when they could not be read. */
    deployments: readonly WebsiteDeploymentView[] | null;
    isDeploying: boolean;
    /** Whether the website can be deployed at all, so also go back to an earlier version. */
    canDeploy: boolean;
}

export function DeploymentHistoryCard({
    workId,
    deployments,
    isDeploying,
    canDeploy,
}: DeploymentHistoryCardProps) {
    const t = useHistoryTexts();
    const dateTimeText = useDateTimeText();
    const [chosen, setChosen] = useState<WebsiteDeploymentView | null>(null);
    const hasOpenDeployment = Boolean(deployments?.some(({ result }) => result === 'inProgress'));
    useFollowedDeployment(hasOpenDeployment && !isDeploying);

    const isFree = !isDeploying && !hasOpenDeployment;
    const canGoBack = canDeploy && isFree;
    const onGoBack = canGoBack ? setChosen : undefined;

    if (!deployments) {
        return (
            <HistoryFrame>
                <LoadError />
            </HistoryFrame>
        );
    }

    if (deployments.length === 0) {
        return (
            <HistoryFrame>
                <p className="py-2 text-sm text-text-secondary dark:text-text-secondary-dark">
                    {t('empty')}
                </p>
            </HistoryFrame>
        );
    }

    return (
        <HistoryFrame>
            <DeploymentRows deployments={deployments} onGoBack={onGoBack} />
            {chosen?.earlierVersion && (
                <GoBackToDeploymentDialog
                    workId={workId}
                    deploymentId={chosen.id}
                    dateText={dateTimeText(chosen.createdAt)}
                    version={chosen.earlierVersion}
                    onClose={() => setChosen(null)}
                />
            )}
        </HistoryFrame>
    );
}
