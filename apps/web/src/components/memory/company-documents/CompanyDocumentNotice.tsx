import type { ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';

interface CompanyDocumentNoticeProps {
    tone?: 'plain' | 'warning';
    /** `alert` for what just went wrong, `status` for a fact about the document. */
    role?: 'status' | 'alert';
    testId: string;
    children: ReactNode;
    /** Buttons at the end of the line. */
    actions?: ReactNode;
}

export function CompanyDocumentNotice({
    tone = 'plain',
    role = 'status',
    testId,
    children,
    actions,
}: CompanyDocumentNoticeProps) {
    const isWarning = tone === 'warning';
    return (
        <div
            role={role}
            data-testid={testId}
            className={cn(
                'flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm',
                isWarning &&
                    'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200',
                !isWarning && 'border-card-border bg-surface-secondary text-text-secondary',
                !isWarning && 'dark:border-white/9 dark:bg-white/5 dark:text-text-secondary-dark',
            )}
        >
            <span className="min-w-0 flex-1 basis-48">{children}</span>
            {actions}
        </div>
    );
}
