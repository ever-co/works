'use client';

import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';

/** A sentence right under the row it is about, with the steps that do work, if there are any. */
export function LadderNote({
    sentence,
    testId,
    children,
}: {
    sentence: string;
    testId: string;
    children?: ReactNode;
}) {
    return (
        <div
            role="alert"
            data-testid={testId}
            className="flex flex-wrap items-center gap-3 rounded-md border border-warning/20 bg-warning/10 px-3 py-2 text-sm text-text dark:text-text-dark"
        >
            <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden />
            <p className="min-w-0 flex-1 basis-56">{sentence}</p>
            {children}
        </div>
    );
}
