'use client';

import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { RefreshCw } from 'lucide-react';
import { checkRepositoryName } from '@/app/actions/work-source-repository';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import type { RepositoryNameCheckResult } from '@/lib/works/repository-name-check.shared';

const PROBLEM_OUTCOMES: readonly RepositoryNameCheckResult['outcome'][] = [
    'refused',
    'notAllowed',
    'failed',
];

interface RepositoryNameCheckProps {
    readonly workId: string;
    /** Stands in front of the button: the name of the repository, or a sentence. */
    readonly children: ReactNode;
    /** What to do next once the Work follows the repository. */
    readonly movedHint?: string;
}

export function RepositoryNameCheck({ workId, children, movedHint }: RepositoryNameCheckProps) {
    const t = useTranslations('dashboard.workDetail.settings.repositoryNameCheck');
    const router = useRouter();
    const [isChecking, setIsChecking] = useState(false);
    const [result, setResult] = useState<RepositoryNameCheckResult | null>(null);

    const handleCheck = async () => {
        setIsChecking(true);
        setResult(null);
        try {
            const next = await checkRepositoryName(workId);
            setResult(next);
            if (next.outcome === 'moved') {
                router.refresh();
            }
        } catch {
            setResult({ outcome: 'failed' });
        } finally {
            setIsChecking(false);
        }
    };

    return (
        <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {children}
                <Button
                    size="sm"
                    variant="secondary"
                    loading={isChecking}
                    data-testid="repository-name-check"
                    onClick={() => void handleCheck()}
                >
                    {!isChecking && <RefreshCw className="me-1.5 h-3.5 w-3.5" />}
                    {t('action')}
                </Button>
            </div>
            {result && <CheckAnswer result={result} movedHint={movedHint} />}
        </div>
    );
}

function CheckAnswer({
    result,
    movedHint,
}: {
    readonly result: RepositoryNameCheckResult;
    readonly movedHint?: string;
}) {
    const t = useTranslations('dashboard.workDetail.settings.repositoryNameCheck');
    const isProblem = PROBLEM_OUTCOMES.includes(result.outcome);
    const showsMovedHint = result.outcome === 'moved' && Boolean(movedHint);

    const answerText = (): string => {
        switch (result.outcome) {
            case 'moved':
                return t('moved', { previous: result.previous, current: result.current });
            case 'reconnected':
                return t('reconnected', { current: result.current });
            case 'unchanged':
                return t('unchanged', { current: result.current });
            case 'refused':
                return t(`refusals.${result.refusal}`, { previous: result.previous });
            case 'notAllowed':
                return t('notAllowed');
            case 'failed':
                return result.message ?? t('failed');
        }
    };

    return (
        <p
            role={isProblem ? 'alert' : 'status'}
            data-testid="repository-name-check-answer"
            className={cn(
                'text-xs leading-relaxed wrap-break-word',
                isProblem ? 'text-danger' : 'text-text-secondary dark:text-text-secondary-dark',
            )}
        >
            {answerText()}
            {showsMovedHint && ` ${movedHint}`}
        </p>
    );
}
