'use client';

import type { ReactNode } from 'react';
import { Link2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useDateTimeText } from '@/components/ui/show-datetime';
import {
    buildDecisionsHref,
    type MissedDecisionLink,
    type MissedMessageLink,
} from '@/lib/api/inbox.shared';

/** On the row that stands above the list because the address asked for it. */
export function InboxLinkMark() {
    const t = useTranslations('dashboard.inbox.linked');
    return (
        <p
            className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-text-secondary dark:text-text-secondary-dark"
            data-testid="inbox-link-mark"
        >
            <Link2 className="w-3 h-3" aria-hidden="true" />
            {t('mark')}
        </p>
    );
}

function LinkNotice({ text, children }: { text: string; children?: ReactNode }) {
    return (
        <div role="status" className="space-y-3" data-testid="inbox-link-notice">
            <p className="text-sm text-text dark:text-text-dark">{text}</p>
            {children}
        </div>
    );
}

function RetryButton({ onRetry }: { onRetry: () => void }) {
    const t = useTranslations('dashboard.inbox.decisions.error');
    return (
        <Button variant="secondary" size="sm" onClick={onRetry} data-testid="inbox-link-retry">
            {t('retry')}
        </Button>
    );
}

/** Why the decision of a link is not on screen. Nothing else is opened in its place. */
export function MissedDecision({
    linked,
    onRetry,
}: {
    linked: MissedDecisionLink;
    onRetry: () => void;
}) {
    const t = useTranslations('dashboard.inbox.linked');
    const tDecisions = useTranslations('dashboard.inbox.decisions');
    const dateTimeText = useDateTimeText();

    if (linked.state === 'gone') return <LinkNotice text={t('decisionGone')} />;
    if (linked.state === 'failed') {
        return (
            <LinkNotice text={t('decisionFailed')}>
                <RetryButton onRetry={onRetry} />
            </LinkNotice>
        );
    }

    let text = tDecisions('detail.archivedNote');
    if (linked.state === 'answered') {
        const date = dateTimeText(linked.answeredAt);
        text = date && t('answered', { date });
    }
    return (
        <LinkNotice text={text}>
            <Button
                href={buildDecisionsHref({ tab: linked.state }, linked.id)}
                variant="secondary"
                size="sm"
                data-testid="inbox-link-show"
            >
                {t('show')}
            </Button>
        </LinkNotice>
    );
}

/** The same for a message. */
export function MissedMessage({
    linked,
    onRetry,
}: {
    linked: MissedMessageLink;
    onRetry: () => void;
}) {
    const t = useTranslations('dashboard.inbox.linked');
    if (linked.state === 'gone') return <LinkNotice text={t('messageGone')} />;
    return (
        <LinkNotice text={t('messageFailed')}>
            <RetryButton onRetry={onRetry} />
        </LinkNotice>
    );
}
