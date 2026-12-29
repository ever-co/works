'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Building2, ChevronDown, ChevronRight, FileText } from 'lucide-react';
import type { KbDocumentClass, KbDocumentDto, KbDocumentSource } from '@ever-works/contracts';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { encodeAddressPath } from '@/lib/utils/address-part';
import { cn } from '@/lib/utils/cn';

export interface InheritedDocuments {
    readonly documents: KbDocumentDto[];
    readonly failed: boolean;
}

const NONE: InheritedDocuments = { documents: [], failed: false };

/**
 * The Organization's documents that apply to a Work. The answer also holds the
 * Work's own documents that replace one of them (`workId` set): those stand in
 * the Work's own groups already.
 */
export function useInheritedDocuments(workId: string, reloadKey: string): InheritedDocuments {
    const [inherited, setInherited] = useState<InheritedDocuments>(NONE);

    useEffect(() => {
        let cancelled = false;
        // eslint-disable-next-line no-restricted-syntax -- same-origin proxy, like the document list
        fetch(`/api/works/${encodeURIComponent(workId)}/kb/inheritable`, { cache: 'no-store' })
            .then(async (res) => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return (await res.json()) as KbDocumentDto[];
            })
            .then((rows) => {
                if (cancelled) return;
                const documents = rows.filter((doc) => doc.workId === null);
                setInherited({ documents, failed: false });
            })
            .catch((err: unknown) => {
                if (cancelled) return;
                console.error("Failed to load the organization's documents:", err);
                setInherited({ documents: [], failed: true });
            });
        return () => {
            cancelled = true;
        };
    }, [workId, reloadKey]);

    return inherited;
}

export interface InheritedFilter {
    readonly classes: readonly KbDocumentClass[];
    readonly sources: readonly KbDocumentSource[];
    readonly search: string;
    /** Paths the Work has a document of its own at: that one opens there. */
    readonly ownPaths: ReadonlySet<string>;
}

/**
 * The answer is the complete list, so the filters of the tree are applied here.
 * Its rows carry no text of the document: the search looks at name and address.
 */
export function filterInherited(
    documents: readonly KbDocumentDto[],
    filter: InheritedFilter,
): KbDocumentDto[] {
    const needle = filter.search.toLowerCase();
    const matches = (doc: KbDocumentDto): boolean => {
        if (filter.ownPaths.has(doc.path)) return false;
        if (filter.classes.length > 0 && !filter.classes.includes(doc.class)) return false;
        if (filter.sources.length > 0 && !filter.sources.includes(doc.source)) return false;
        const searched = [doc.title, doc.path, doc.description ?? ''];
        return searched.some((text) => text.toLowerCase().includes(needle));
    };
    return documents.filter(matches).sort(byClassThenTitle);
}

function byClassThenTitle(a: KbDocumentDto, b: KbDocumentDto): number {
    const byClass = a.class.localeCompare(b.class);
    if (byClass !== 0) return byClass;
    return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
}

interface KbInheritedGroupProps {
    readonly workId: string;
    readonly documents: readonly KbDocumentDto[];
    readonly failed: boolean;
    readonly currentDocPath: string | null;
}

/** "Inherited from organization" under the Work's own documents in the tree. */
export function KbInheritedGroup({
    workId,
    documents,
    failed,
    currentDocPath,
}: KbInheritedGroupProps) {
    const t = useTranslations('dashboard.workDetail.kb');
    const [open, setOpen] = useState(true);

    if (failed) {
        return (
            <p
                data-testid="kb-tree-inherited-error"
                role="status"
                className="mt-2 px-2 py-1 text-xs text-text-secondary dark:text-text-secondary-dark/80"
            >
                {t('inherited.loadFailed')}
            </p>
        );
    }
    if (documents.length === 0) return null;

    const Chevron = open ? ChevronDown : ChevronRight;
    return (
        <section
            data-testid="kb-tree-inherited"
            className="mt-2 flex flex-col border-t border-border/60 pt-2 dark:border-border-dark/60"
        >
            <button
                type="button"
                onClick={() => setOpen((prev) => !prev)}
                aria-expanded={open}
                data-testid="kb-tree-inherited-toggle"
                className={cn(
                    'flex w-full items-center gap-1.5 rounded px-2 py-1 text-start',
                    'text-[11px] font-semibold uppercase tracking-wider',
                    'text-text-muted hover:bg-card-hover dark:text-text-secondary-dark',
                    'dark:hover:bg-card-primary-dark/40',
                )}
            >
                <Chevron className="h-3 w-3 shrink-0 rtl:-scale-x-100" aria-hidden="true" />
                <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t('panes.tree.inheritedSection.title')}</span>
                <span className="ms-auto text-text-muted/60">({documents.length})</span>
            </button>
            {open ? (
                <ul className="ms-2 flex flex-col gap-0.5 border-s border-border/60 ps-2 dark:border-border-dark/60">
                    {documents.map((doc) => (
                        <InheritedRow
                            key={doc.id}
                            workId={workId}
                            doc={doc}
                            isActive={doc.path === currentDocPath}
                        />
                    ))}
                </ul>
            ) : null}
        </section>
    );
}

interface InheritedRowProps {
    readonly workId: string;
    readonly doc: KbDocumentDto;
    readonly isActive: boolean;
}

function InheritedRow({ workId, doc, isActive }: InheritedRowProps) {
    const t = useTranslations('dashboard.workDetail.kb');
    return (
        <li>
            <Link
                href={`${ROUTES.DASHBOARD_WORK_KB(workId)}/${encodeAddressPath(doc.path)}`}
                data-testid={`kb-tree-inherited-${doc.class}-${doc.slug}`}
                data-doc-path={doc.path}
                data-source="inherited"
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                    'flex items-center gap-2 rounded px-2 py-1 text-sm transition-colors',
                    isActive
                        ? 'bg-primary/10 text-text dark:bg-primary/20 dark:text-text-dark'
                        : 'text-text-secondary hover:bg-card-hover hover:text-text dark:text-text-secondary-dark/80 dark:hover:bg-card-primary-dark/40 dark:hover:text-text-dark',
                )}
            >
                <FileText
                    className="h-3.5 w-3.5 shrink-0 text-text-muted dark:text-text-muted-dark/60"
                    aria-hidden="true"
                />
                <span dir="auto" className="truncate">
                    {doc.title || doc.path}
                </span>
                <span
                    title={t('panes.tree.inheritedSection.lockedLabel')}
                    className="ms-auto shrink-0 rounded-full bg-card-hover px-1.5 py-0.5 text-[10px] text-text-muted dark:bg-card-primary-dark/40 dark:text-text-secondary-dark"
                >
                    {t('inherited.badge')}
                </span>
            </Link>
        </li>
    );
}
