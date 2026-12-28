'use client';

import { useState } from 'react';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { KIND_ICONS } from '@/components/common/composer/AttachmentStrip';
import { fileIconKind, formatBytes } from '@/components/common/composer/attachments';
import type { TaskChatFile } from '@/lib/api/tasks';
import { cn } from '@/lib/utils/cn';
import { safeDownloadHref } from '@/lib/utils/safe-link';

const FRAME =
    'block max-w-full overflow-hidden rounded-md border border-border/60 text-[11px] text-text dark:border-border-dark/60 dark:text-text-dark';

function MessageFile({ file }: { file: TaskChatFile }) {
    const t = useTranslations('dashboard.tasksPage.chatFiles');
    const tDetail = useTranslations('dashboard.tasksPage.detail');
    const locale = useLocale();
    const [isBroken, setIsBroken] = useState(false);

    const name = file.filename?.trim() || t('unnamed');
    const href = safeDownloadHref(file.url);
    const kind = fileIconKind(name, file.mimeType ?? '');
    const Icon = KIND_ICONS[kind];
    const showsPicture = kind === 'image' && href !== null && !isBroken;
    const hasSize = typeof file.sizeBytes === 'number';

    const content = (
        <>
            {showsPicture && (
                <span className="relative block h-28 w-44 max-w-full bg-surface-secondary dark:bg-surface-secondary-dark">
                    {/* `unoptimized`: the optimizer would ask for the file without the session. */}
                    <Image
                        src={href}
                        alt=""
                        fill
                        unoptimized
                        loading="lazy"
                        sizes="11rem"
                        className="object-cover"
                        onError={() => setIsBroken(true)}
                    />
                </span>
            )}
            <span
                className={cn(
                    'flex min-w-0 items-center gap-1.5 px-2 py-1',
                    showsPicture && 'max-w-44',
                    !showsPicture && 'max-w-64',
                )}
            >
                <Icon className="size-3 shrink-0" aria-hidden />
                <span dir="auto" className="truncate">
                    {name}
                </span>
                {hasSize && (
                    <span className="shrink-0 text-text-muted dark:text-text-muted-dark">
                        {formatBytes(file.sizeBytes ?? 0, locale)}
                    </span>
                )}
                {href === null && (
                    <span className="shrink-0 text-text-muted dark:text-text-muted-dark">
                        {t('unavailable')}
                    </span>
                )}
            </span>
        </>
    );

    if (href === null) {
        return (
            <span title={name} className={FRAME}>
                {content}
            </span>
        );
    }
    return (
        <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title={name}
            aria-label={tDetail('openFile', { filename: name })}
            className={cn(FRAME, 'hover:border-primary/60 dark:hover:border-primary/60')}
        >
            {content}
        </a>
    );
}

/** The files sent with a message of the Task chat. A file nobody can open any more is still named. */
export function TaskChatFiles({ files }: { files: readonly TaskChatFile[] }) {
    const t = useTranslations('dashboard.tasksPage.chatFiles');
    if (files.length === 0) return null;
    return (
        <ul
            aria-label={t('list')}
            data-testid="task-chat-files"
            className="mt-2 flex flex-wrap items-end gap-2"
        >
            {files.map((file, index) => (
                <li key={`${file.uploadId}-${index}`} className="max-w-full">
                    <MessageFile file={file} />
                </li>
            ))}
        </ul>
    );
}
