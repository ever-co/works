'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useDateTimeText } from '@/components/ui/show-datetime';
import {
    checkCommunityPrsNow,
    readCommunityPrStatus,
    type CommunityPrProblem,
    type CommunityPrStatus,
} from '@/lib/api/community-prs-client';

const PROBLEM_TEXT = {
    git_connection: 'problem.gitConnection',
    repository_access: 'problem.repositoryAccess',
    ai_credits: 'problem.aiCredits',
    ai_provider: 'problem.aiProvider',
    unknown: 'problem.unknown',
} as const;

interface CommunityPrStatusPanelProps {
    workId: string;
    isPaused: boolean;
    /** Only people who may edit the Work are offered a check of their own. */
    canCheck: boolean;
}

/** When the community pull requests were last checked, what came of it, and what stopped it. */
export function CommunityPrStatusPanel({
    workId,
    isPaused,
    canCheck,
}: CommunityPrStatusPanelProps) {
    const t = useTranslations('dashboard.workDetail.settings.communityPrStatus');
    const [status, setStatus] = useState<CommunityPrStatus | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isChecking, setIsChecking] = useState(false);

    const load = useCallback(async () => {
        setIsLoading(true);
        setStatus(await readCommunityPrStatus(workId));
        setIsLoading(false);
    }, [workId]);

    useEffect(() => {
        void load();
    }, [load]);

    const checkNow = async () => {
        const previousCheckAt = status?.lastCheckedAt;
        setIsChecking(true);
        const itemsAdded = await checkCommunityPrsNow(workId);
        const nextStatus = await readCommunityPrStatus(workId);
        setIsChecking(false);
        if (nextStatus) setStatus(nextStatus);

        // Another check may hold the turn: the answer then says 0 items and nothing was looked at.
        const wasChecked = Boolean(nextStatus) && nextStatus?.lastCheckedAt !== previousCheckAt;
        if (!wasChecked) {
            toast.warning(t('noAnswer'));
            return;
        }
        if (nextStatus?.problem) return;
        if (itemsAdded === null) {
            toast.warning(t('noAnswer'));
            return;
        }
        if (itemsAdded) {
            toast.success(t('itemsAdded', { count: itemsAdded }));
            return;
        }
        toast.success(t('nothingNew'));
    };

    if (isLoading) {
        return (
            <Section>
                <p
                    role="status"
                    className="flex items-center gap-2 text-xs text-text-muted dark:text-text-muted-dark"
                >
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    {t('loading')}
                </p>
            </Section>
        );
    }

    if (!status) {
        return (
            <Section>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <p role="alert" className="text-xs text-danger">
                        {t('loadFailed')}
                    </p>
                    <Button type="button" variant="secondary" size="sm" onClick={() => void load()}>
                        {t('retry')}
                    </Button>
                </div>
            </Section>
        );
    }

    return (
        <Section>
            <StatusFacts status={status} />
            {isPaused && <Note>{t('paused')}</Note>}
            {!status.isApplyingOn && <Note>{t('applyingOff')}</Note>}
            {status.problem && <Problem problem={status.problem} />}
            {canCheck && status.isApplyingOn && (
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={isChecking}
                    onClick={() => void checkNow()}
                >
                    {isChecking ? t('checking') : t('checkNow')}
                </Button>
            )}
        </Section>
    );
}

function Section({ children }: { children: ReactNode }) {
    return (
        <div
            data-testid="community-pr-status"
            className="space-y-3 border-t border-card-border pt-4 dark:border-border-secondary-dark"
        >
            {children}
        </div>
    );
}

function StatusFacts({ status }: { status: CommunityPrStatus }) {
    const t = useTranslations('dashboard.workDetail.settings.communityPrStatus');
    const dateTimeText = useDateTimeText();

    const lastCheck = status.lastCheckedAt ? dateTimeText(status.lastCheckedAt) : t('neverChecked');

    return (
        <dl className="space-y-1.5">
            <Fact label={t('repository')}>
                <bdi>{status.repository}</bdi>
            </Fact>
            <Fact label={t('lastCheck')}>{lastCheck}</Fact>
            <Fact label={t('added')}>{status.totalItemsAdded}</Fact>
        </dl>
    );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex flex-wrap items-baseline gap-x-3 text-xs">
            <dt className="text-text-muted dark:text-text-muted-dark sm:w-40 sm:shrink-0">
                {label}
            </dt>
            <dd className="min-w-0 break-words text-text dark:text-text-dark">{children}</dd>
        </div>
    );
}

function Note({ children }: { children: ReactNode }) {
    return <p className="text-xs text-text-muted dark:text-text-muted-dark">{children}</p>;
}

function Problem({ problem }: { problem: CommunityPrProblem }) {
    const t = useTranslations('dashboard.workDetail.settings.communityPrStatus');
    return (
        <div
            role="alert"
            className="space-y-1 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-xs"
        >
            <p className="font-medium text-danger">{t('problem.title')}</p>
            <p className="text-text dark:text-text-dark">{t(PROBLEM_TEXT[problem.reason])}</p>
            {problem.message && (
                <p dir="ltr" className="break-words text-text-muted dark:text-text-muted-dark">
                    {problem.message}
                </p>
            )}
        </div>
    );
}
