'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import {
    queuedReasonKey,
    queuedReasonLink,
    type QueuedReasonContext,
} from '@/lib/runs/queued-reason';

/** Why a run waits, in one sentence, with the way to end it for a person who can. */
export function QueuedReason({
    code,
    ...context
}: QueuedReasonContext & { code: string | null | undefined }) {
    const t = useTranslations('dashboard.queuedReason');
    const key = queuedReasonKey(code, context);
    const link = queuedReasonLink(key, context);

    return (
        <>
            {t(key)}
            {link ? (
                <>
                    {' '}
                    <Link href={link.href} className="font-medium text-primary hover:underline">
                        {t(`links.${link.labelKey}`)}
                    </Link>
                </>
            ) : null}
        </>
    );
}
