'use client';

import { useTranslations } from 'next-intl';
import { Info } from 'lucide-react';
import type { SharedViewSettingsDto } from '@ever-works/contracts/api';

type SettingsLine =
    'off' | 'on' | 'boardPublished' | 'nothingPublished' | 'searchAllowed' | 'searchBlocked';

function readableSettings(settings: SharedViewSettingsDto): SettingsLine[] {
    if (settings.status !== 'active') return ['off'];

    const lines: SettingsLine[] = ['on'];
    if (settings.sections.board) lines.push('boardPublished');
    else lines.push('nothingPublished');
    if (settings.searchIndexable) lines.push('searchAllowed');
    else lines.push('searchBlocked');
    return lines;
}

/** What a member who does not own the workspace may know: whether it is shared, never the link. */
export function SharingReadOnly({ settings }: { settings: SharedViewSettingsDto }) {
    const t = useTranslations('dashboard.sharing.readOnly');
    const lines = readableSettings(settings);

    return (
        <section className="space-y-3 rounded-lg border border-border dark:border-border-dark p-4 text-sm sm:p-6">
            <p className="flex items-start gap-2 font-medium text-text dark:text-text-dark">
                <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                {t('notice')}
            </p>
            <ul className="space-y-1 text-text-secondary dark:text-text-secondary-dark">
                {lines.map((line) => (
                    <li key={line}>{t(line)}</li>
                ))}
            </ul>
        </section>
    );
}
