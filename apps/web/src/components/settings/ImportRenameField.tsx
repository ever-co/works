'use client';

import { useId, type ReactNode } from 'react';
import { Check, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import type { RenameStatus } from '@/lib/account/import-renames';
import { TYPED_WORK_SLUG_MAX_LENGTH } from '@/lib/works/work-slug.shared';
import type { ImportRename } from './use-import-renames';

function Problem({ children }: { children: ReactNode }) {
    return (
        <span className="flex items-start gap-1.5 text-warning">
            <X aria-hidden="true" className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span className="min-w-0">{children}</span>
        </span>
    );
}

function StatusText({
    status,
    onChange,
}: {
    status: RenameStatus;
    onChange: (name: string) => void;
}) {
    const t = useTranslations('dashboard.settings.data.import.rename');
    switch (status.kind) {
        case 'empty':
            return <Problem>{t('empty')}</Problem>;
        case 'tooLong':
            return <Problem>{t('tooLong', { max: TYPED_WORK_SLUG_MAX_LENGTH })}</Problem>;
        case 'repeated':
            return <Problem>{t('repeated', { slug: status.slug })}</Problem>;
        case 'checking':
            return t('checking');
        case 'unknown':
            return t('unknown');
        case 'free':
            return (
                <span className="flex items-start gap-1.5 text-success">
                    <Check aria-hidden="true" className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    <span className="min-w-0">{t('available', { slug: status.slug })}</span>
                </span>
            );
        case 'taken': {
            const { slug, suggestion } = status;
            return (
                <Problem>
                    {t('taken', { slug })}{' '}
                    {suggestion && (
                        <button
                            type="button"
                            onClick={() => onChange(suggestion)}
                            className="cursor-pointer text-start font-medium underline underline-offset-2 hover:no-underline"
                        >
                            {t('useSuggestion', { suggestion })}
                        </button>
                    )}
                </Problem>
            );
        }
    }
}

interface ImportRenameFieldProps {
    /** `null` while the Work is not answered with a new slug: there is nothing to type then. */
    rename: ImportRename | null;
    isDisabled: boolean;
    onChange: (name: string) => void;
}

const FIELD_ERRORS: ReadonlySet<RenameStatus['kind']> = new Set([
    'empty',
    'tooLong',
    'repeated',
    'taken',
]);

/** The slug of a Work that is imported next to the one that already has its own. */
export function ImportRenameField({ rename, isDisabled, onChange }: ImportRenameFieldProps) {
    const t = useTranslations('dashboard.settings.data.import.rename');
    const statusId = useId();
    if (!rename) return null;
    const { name, status } = rename;
    return (
        <div className="mt-3 space-y-1.5">
            <Input
                label={t('label')}
                value={name}
                onChange={(event) => onChange(event.target.value)}
                disabled={isDisabled}
                dir="ltr"
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={FIELD_ERRORS.has(status.kind)}
                aria-describedby={statusId}
            />
            <div
                id={statusId}
                role="status"
                className="text-xs leading-relaxed text-text-muted dark:text-text-muted-dark break-words"
            >
                <StatusText status={status} onChange={onChange} />
            </div>
        </div>
    );
}
