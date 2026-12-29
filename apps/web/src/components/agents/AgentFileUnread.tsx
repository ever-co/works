'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { LoadFailedNotice } from '@/components/common/LoadFailedNotice';
import type { AgentFileName } from '@/lib/api/agents';

/** Stands in place of the field of a file that could not be read. An empty field would look like a lost text. */
export function AgentFileUnread({
    name,
    onRetry,
}: {
    name: AgentFileName;
    onRetry: () => Promise<void>;
}) {
    const t = useTranslations('dashboard.agentsPage.instructions');
    const tLists = useTranslations('dashboard.listLoadFailed');
    const [isReading, setIsReading] = useState(false);

    const readAgain = async () => {
        setIsReading(true);
        await onRetry();
        setIsReading(false);
    };

    return (
        <LoadFailedNotice
            text={t('loadFailed', { file: name })}
            hint={tLists('hint')}
            onRetry={() => void readAgain()}
            isRetrying={isReading}
        />
    );
}
