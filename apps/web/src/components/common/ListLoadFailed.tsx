'use client';

import { useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { LoadFailedNotice } from './LoadFailedNotice';

/** Stands for a number or a name that could not be read. A zero would be a claim. */
export const NOT_KNOWN = '–';

/** The lists that have a sentence of their own, under `dashboard.listLoadFailed`. */
export type NamedList =
    | 'works'
    | 'agents'
    | 'teams'
    | 'orgChart'
    | 'templates'
    | 'tasks'
    | 'channels'
    | 'emailAddresses'
    | 'connections'
    | 'apiKeys'
    | 'integrationKeys'
    | 'organizations'
    | 'memoryDocuments';

interface ListLoadFailedProps {
    list: NamedList;
    onRetry: () => void;
    isRetrying?: boolean;
    className?: string;
}

/** Stands in place of the empty state of a list that could not be loaded. */
export function ListLoadFailed({ list, ...notice }: ListLoadFailedProps) {
    const t = useTranslations('dashboard.listLoadFailed');

    return <LoadFailedNotice text={t(list)} hint={t('hint')} {...notice} />;
}

/** The same for a list that the server part of the page reads: it asks for the page again. */
export function PageListLoadFailed({ list, className }: { list: NamedList; className?: string }) {
    const router = useRouter();
    const [isRetrying, startRetry] = useTransition();
    const loadPageAgain = () => startRetry(() => router.refresh());

    return (
        <ListLoadFailed
            list={list}
            onRetry={loadPageAgain}
            isRetrying={isRetrying}
            className={className}
        />
    );
}
