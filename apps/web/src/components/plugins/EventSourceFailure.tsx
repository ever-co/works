'use client';

import {
    eventSourceFailureNeedsAttention,
    readEventSourceFailure,
    type EventSourceFailure,
    type EventSourceFailureReason,
} from '@ever-works/contracts';
import { AlertTriangle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { SHORT_DATE, useDateTimeText } from '@/components/ui/show-datetime';
import type { UserPlugin } from '@/lib/api/plugins';
import { cn } from '@/lib/utils/cn';

const WHAT_TO_DO = {
    credential_rejected: 'credentialRejected',
    permission_missing: 'permissionMissing',
    rate_limited: 'rateLimited',
    unreachable: 'unreachable',
    failed: 'failed',
} as const satisfies Record<EventSourceFailureReason, string>;

function failureToShow(plugin: UserPlugin): EventSourceFailure | null {
    if (!plugin.enabled) {
        return null;
    }
    const failure = readEventSourceFailure(plugin.metadata);
    if (!eventSourceFailureNeedsAttention(failure)) {
        return null;
    }
    return failure;
}

/** "Pipedrive" for "Pipedrive Connector": the sentence is about the service. */
function serviceName(plugin: UserPlugin): string {
    return plugin.name.replace(/ Connector$/, '');
}

export function EventSourceFailureLabel({
    plugin,
    className,
}: {
    plugin: UserPlugin;
    className?: string;
}) {
    const t = useTranslations('dashboard.plugins.eventSource');

    if (!failureToShow(plugin)) {
        return null;
    }

    return (
        <span className={cn('inline-flex items-center gap-1 text-warning', className)}>
            <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-warning" />
            {t('notReading')}
        </span>
    );
}

export function EventSourceFailureNotice({ plugin }: { plugin: UserPlugin }) {
    const t = useTranslations('dashboard.plugins.eventSource');
    const dateTimeText = useDateTimeText();
    const failure = failureToShow(plugin);

    if (!failure) {
        return null;
    }

    const name = serviceName(plugin);
    let sinceWhen = t('never', { name });
    if (failure.lastReadAt) {
        const date = dateTimeText(failure.lastReadAt, SHORT_DATE);
        sinceWhen = date && t('sinceDate', { name, date });
    }

    return (
        <div
            role="status"
            className="flex items-start gap-2 p-3 bg-warning/10 border border-warning/20 rounded-lg"
        >
            <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-1 text-sm">
                {/* The date is empty until the page is mounted: the height keeps the form in its place. */}
                <p className="min-h-5 wrap-anywhere font-medium text-text dark:text-text-dark">
                    {sinceWhen}
                </p>
                <p className="wrap-anywhere text-text-secondary dark:text-text-secondary-dark">
                    {t(WHAT_TO_DO[failure.reason])}
                </p>
            </div>
        </div>
    );
}
