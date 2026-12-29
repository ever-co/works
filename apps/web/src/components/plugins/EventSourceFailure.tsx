'use client';

import {
    eventSourceFailureLeavesAPart,
    eventSourceFailureNeedsAttention,
    eventSourceUnreadPartNeedsAttention,
    readEventSourceFailure,
    readEventSourceUnreadParts,
    type EventSourceFailure,
    type EventSourceFailureReason,
    type EventSourceUnreadPart,
} from '@ever-works/contracts';
import { AlertTriangle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { SHORT_DATE, useDateTimeText } from '@/components/ui/show-datetime';
import type { UserPlugin } from '@/lib/api/plugins';
import { cn } from '@/lib/utils/cn';

const WHAT_TO_DO = {
    credential_rejected: 'credentialRejected',
    permission_missing: 'permissionMissing',
    not_a_member: 'notAMember',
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

/** The parts to name while the source itself can be read. */
function unreadPartsToShow(plugin: UserPlugin): EventSourceUnreadPart[] {
    if (!plugin.enabled || failureToShow(plugin)) {
        return [];
    }
    return readEventSourceUnreadParts(plugin.metadata).filter(eventSourceUnreadPartNeedsAttention);
}

/** "Pipedrive" for "Pipedrive Connector": the sentence is about the service. */
export function serviceName(plugin: UserPlugin): string {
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

    const failure = failureToShow(plugin);
    const hasUnreadParts = unreadPartsToShow(plugin).length > 0;

    if (!failure && !hasUnreadParts) {
        return null;
    }

    const failureLeavesAPart = failure !== null && eventSourceFailureLeavesAPart(failure);
    const isReadInPart = hasUnreadParts || failureLeavesAPart;

    return (
        <span className={cn('inline-flex items-center gap-1 text-warning', className)}>
            <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-warning" />
            {isReadInPart ? t('notReadingAll') : t('notReading')}
        </span>
    );
}

function Notice({ sinceWhen, children }: { sinceWhen: string; children: ReactNode }) {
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
                {children}
            </div>
        </div>
    );
}

function WhatToDo({ children }: { children: ReactNode }) {
    return (
        <p className="wrap-anywhere text-text-secondary dark:text-text-secondary-dark">
            {children}
        </p>
    );
}

export function EventSourceFailureNotice({ plugin }: { plugin: UserPlugin }) {
    const t = useTranslations('dashboard.plugins.eventSource');
    const dateTimeText = useDateTimeText();
    const failure = failureToShow(plugin);

    if (!failure) {
        return <UnreadPartsNotice plugin={plugin} />;
    }

    const name = serviceName(plugin);
    const lastReadAt = failure.lastPartReadAt ?? failure.lastReadAt;
    let sinceWhen = t('never', { name });
    if (eventSourceFailureLeavesAPart(failure)) {
        const date = dateTimeText(failure.lastReadAt ?? failure.firstFailedAt, SHORT_DATE);
        sinceWhen = date && t('notAllSince', { name, date });
    } else if (lastReadAt) {
        const date = dateTimeText(lastReadAt, SHORT_DATE);
        sinceWhen = date && t('sinceDate', { name, date });
    }

    return (
        <Notice sinceWhen={sinceWhen}>
            <WhatToDo>{t(WHAT_TO_DO[failure.reason])}</WhatToDo>
        </Notice>
    );
}

function UnreadPartsNotice({ plugin }: { plugin: UserPlugin }) {
    const t = useTranslations('dashboard.plugins.eventSource');
    const dateTimeText = useDateTimeText();
    const parts = unreadPartsToShow(plugin);

    if (parts.length === 0) {
        return null;
    }

    const [firstFailedAt] = parts.map((part) => part.firstFailedAt).sort();
    const date = dateTimeText(firstFailedAt, SHORT_DATE);
    const sinceWhen = date && t('notAllSince', { name: serviceName(plugin), date });

    return (
        <Notice sinceWhen={sinceWhen}>
            {namesByReason(parts).map(([reason, names]) => (
                <WhatToDo key={reason}>
                    <NotRead names={names} /> {t(WHAT_TO_DO[reason])}
                </WhatToDo>
            ))}
        </Notice>
    );
}

interface NamedPart {
    part: string;
    name?: string;
    reason: EventSourceFailureReason;
}

/** What to do is the same for every part with the same reason. */
export function namesByReason(parts: NamedPart[]): [EventSourceFailureReason, string[]][] {
    const names = new Map<EventSourceFailureReason, string[]>();
    for (const { part, name = part, reason } of parts) {
        names.set(reason, [...(names.get(reason) ?? []), name]);
    }
    return [...names];
}

export function NotRead({ names }: { names: string[] }) {
    const t = useTranslations('dashboard.plugins.eventSource');
    return t.rich('notRead', { parts: () => <PartNames names={names} /> });
}

/** The names come from the settings or the service, so each one keeps its own writing direction. */
function PartNames({ names }: { names: string[] }) {
    const list = new Intl.ListFormat(useLocale(), { type: 'conjunction' });

    return list
        .formatToParts(names)
        .map(({ type, value }, index) =>
            type === 'element' ? <bdi key={index}>{value}</bdi> : value,
        );
}
