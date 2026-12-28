'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { libraryDocumentHref } from '@/lib/kb/document-href';
import { cn } from '@/lib/utils/cn';

interface MemoryDocumentTitleProps {
    document: { id: string; title: string; path: string; workId: string | null };
    /** Whether the person may open the document's page. Without it the title is plain text. */
    isOpenable: boolean;
    className?: string;
}

/** The title of a document in a list of the Memory page, as a link to its page. */
export function MemoryDocumentTitle({ document, isOpenable, className }: MemoryDocumentTitleProps) {
    const t = useTranslations('dashboard.memoryPage');
    if (!isOpenable) {
        return (
            <span dir="auto" title={document.title} className={cn('truncate', className)}>
                {document.title}
            </span>
        );
    }
    return (
        <Link
            dir="auto"
            href={libraryDocumentHref(document)}
            aria-label={t('openDocument', { title: document.title })}
            title={document.title}
            className={cn('truncate hover:underline', className)}
        >
            {document.title}
        </Link>
    );
}
