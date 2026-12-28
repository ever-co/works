'use client';

import { useTranslations } from 'next-intl';
import { LoadFailedNotice } from '@/components/common/LoadFailedNotice';

export function ItemsLoadFailed({ onRetry }: { onRetry: () => void }) {
    const tUi = useTranslations('common.ui');

    return <LoadFailedNotice text={tUi('listLoadFailed')} onRetry={onRetry} className="mt-4" />;
}
