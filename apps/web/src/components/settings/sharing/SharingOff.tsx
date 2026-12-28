'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Check, X } from 'lucide-react';

const SEEN = ['board', 'agents', 'recent'] as const;
const NEVER_SEEN = ['chat', 'decisions', 'runs', 'memory', 'names'] as const;

function SeenList({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div>
            <h4 className="text-sm font-medium text-text dark:text-text-dark">{title}</h4>
            <ul className="mt-2 space-y-1.5 text-sm text-text-secondary dark:text-text-secondary-dark">
                {children}
            </ul>
        </div>
    );
}

interface SharingOffProps {
    /** Sharing was on before, so its link still exists. */
    hasOlderLink: boolean;
    actions: ReactNode;
}

/** What turning sharing on means, before anybody turns it on. */
export function SharingOff({ hasOlderLink, actions }: SharingOffProps) {
    const t = useTranslations('dashboard.sharing');

    return (
        <section
            aria-labelledby="sharing-off-title"
            className="space-y-5 rounded-lg border border-border dark:border-border-dark p-4 sm:p-6"
        >
            <div className="space-y-1">
                <h3
                    id="sharing-off-title"
                    className="text-base font-semibold text-text dark:text-text-dark"
                >
                    {t('off.title')}
                </h3>
                <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                    {t('off.body')}
                </p>
                {hasOlderLink && (
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                        {t('off.olderLink')}
                    </p>
                )}
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
                <SeenList title={t('seen.title')}>
                    {SEEN.map((key) => (
                        <li key={key} className="flex items-start gap-2">
                            <Check
                                aria-hidden="true"
                                className="mt-0.5 h-4 w-4 shrink-0 text-success"
                            />
                            {t(`seen.${key}`)}
                        </li>
                    ))}
                </SeenList>
                <SeenList title={t('neverSeen.title')}>
                    {NEVER_SEEN.map((key) => (
                        <li key={key} className="flex items-start gap-2">
                            <X
                                aria-hidden="true"
                                className="mt-0.5 h-4 w-4 shrink-0 text-text-muted dark:text-text-muted-dark"
                            />
                            {t(`neverSeen.${key}`)}
                        </li>
                    ))}
                </SeenList>
            </div>
            <div className="flex flex-wrap gap-3">{actions}</div>
        </section>
    );
}
