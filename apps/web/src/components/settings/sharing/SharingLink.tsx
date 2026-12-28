'use client';

import { useTranslations } from 'next-intl';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import type { SharedViewSettingsDto } from '@ever-works/contracts/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SHORT_DATE, useDateTimeText, useRelativeTimeText } from '@/components/ui/show-datetime';
import { useShortcut } from '@/lib/hooks/use-shortcut';
import { SHORTCUT_PRIORITY } from '@/lib/keyboard/shortcut-registry';

function isCopyKey(event: KeyboardEvent): boolean {
    const isShortcut = event.ctrlKey || event.metaKey || event.altKey;
    return event.key === 'c' && !isShortcut;
}

function LinkHistory({ settings }: { settings: SharedViewSettingsDto }) {
    const t = useTranslations('dashboard.sharing.link');
    const dateText = useDateTimeText();
    const relativeText = useRelativeTimeText();

    const { tokenRotatedAt, createdAt, viewCount, lastViewedAt } = settings;
    const isReplaced = tokenRotatedAt !== null;

    return (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted dark:text-text-muted-dark">
            {isReplaced && (
                <li>{t('regenerated', { date: dateText(tokenRotatedAt, SHORT_DATE) })}</li>
            )}
            {!isReplaced && <li>{t('created', { date: dateText(createdAt, SHORT_DATE) })}</li>}
            {viewCount === 0 && <li>{t('notOpened')}</li>}
            {viewCount > 0 && <li>{t('opened', { count: viewCount })}</li>}
            {lastViewedAt && <li>{t('lastOpened', { time: relativeText(lastViewedAt) })}</li>}
        </ul>
    );
}

interface SharingLinkProps {
    /** `null` when the API could not read the stored link. */
    url: string | null;
    settings: SharedViewSettingsDto;
    /** `c` copies the link, except while a dialog is open. */
    isCopyKeyOn: boolean;
}

/** The link is the secret itself: it stands in a field, which analytics masks, and is never an anchor. */
export function SharingLink({ url, settings, isCopyKeyOn }: SharingLinkProps) {
    const t = useTranslations('dashboard.sharing');

    async function copy() {
        if (!url) return;
        try {
            await navigator.clipboard.writeText(url);
            toast.success(t('link.copied'));
        } catch {
            toast.error(t('link.copyFailed'));
        }
    }

    useShortcut(
        {
            id: 'sharing.copyLink',
            scope: 'settings-sharing',
            priority: SHORTCUT_PRIORITY.screen,
            enabled: url !== null,
        },
        isCopyKey,
        () => {
            if (isCopyKeyOn) void copy();
        },
    );

    return (
        <section className="space-y-3">
            {url ? (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <Input
                        label={t('link.label')}
                        value={url}
                        readOnly
                        dir="ltr"
                        className="truncate font-mono"
                        onFocus={(event) => event.currentTarget.select()}
                        data-testid="sharing-link"
                    />
                    <Button onClick={() => void copy()} className="shrink-0">
                        <Copy aria-hidden="true" className="h-4 w-4" />
                        {t('link.copy')}
                    </Button>
                </div>
            ) : (
                <p role="alert" className="text-sm text-danger">
                    {t('link.unreadable')}
                </p>
            )}
            <LinkHistory settings={settings} />
        </section>
    );
}
