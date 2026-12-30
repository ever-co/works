import { Link } from '@/i18n/navigation';

interface ListFilterNoticeProps {
    /** What the list below is limited to. */
    text: string;
    clearHref: string;
    clearLabel: string;
}

/** Says that a list came in narrowed by a link, and leads back to the whole list. */
export function ListFilterNotice({ text, clearHref, clearLabel }: ListFilterNoticeProps) {
    return (
        <div
            role="status"
            data-testid="list-filter-notice"
            className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-border bg-surface px-4 py-2 text-sm dark:border-border-dark dark:bg-surface-dark"
        >
            <p className="min-w-0 break-words text-text dark:text-text-dark">{text}</p>
            <Link
                href={clearHref}
                className="font-medium text-primary hover:underline dark:text-primary-dark"
            >
                {clearLabel}
            </Link>
        </div>
    );
}
