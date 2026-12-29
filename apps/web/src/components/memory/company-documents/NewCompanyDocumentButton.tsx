'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { FilePlus2 } from 'lucide-react';
import type { KbDocumentClass } from '@ever-works/contracts';
import { createCompanyDocumentAction } from '@/app/actions/company-documents';
import type { CompanyDocumentProblem } from '@/app/actions/company-document-problem';
import { noteLibraryChange } from '@/components/knowledge/reader-state-signal';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useRouter } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { COMPANY_DOCUMENT_LIMITS } from '@/lib/kb/company-document';
import { cn } from '@/lib/utils/cn';
import { CompanyDocumentTypeField } from './CompanyDocumentTypeField';

/** "New company document" on the Memory page: type, title and description, then the editor opens. */
export function NewCompanyDocumentButton({ organizationId }: { organizationId: string }) {
    const t = useTranslations('dashboard.memoryPage.companyDocument');
    const [open, setOpen] = useState(false);
    return (
        <>
            <button
                type="button"
                data-testid="new-company-document"
                onClick={() => setOpen(true)}
                className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm transition-colors',
                    'bg-card dark:bg-card-primary-dark border-card-border dark:border-white/9',
                    'text-text dark:text-text-dark hover:border-border-secondary dark:hover:border-white/20',
                )}
            >
                <FilePlus2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                {t('new')}
            </button>
            {open ? (
                <NewCompanyDocumentDialog
                    organizationId={organizationId}
                    onClose={() => setOpen(false)}
                />
            ) : null}
        </>
    );
}

function NewCompanyDocumentDialog({
    organizationId,
    onClose,
}: {
    organizationId: string;
    onClose: () => void;
}) {
    const t = useTranslations('dashboard.memoryPage.companyDocument');
    const router = useRouter();
    const [type, setType] = useState<KbDocumentClass>('legal');
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<CompanyDocumentProblem | null>(null);
    const canCreate = title.trim().length > 0 && !busy;

    const close = () => {
        if (!busy) onClose();
    };

    const create = async (event: FormEvent) => {
        event.preventDefault();
        if (!canCreate) return;
        setBusy(true);
        setProblem(null);
        const result = await createCompanyDocumentAction({
            organizationId,
            class: type,
            title,
            description,
        }).catch(() => ({ ok: false as const, problem: 'errorFailed' as const }));
        if (result.ok) {
            noteLibraryChange();
            // Stays busy: the editor of the new document replaces this page.
            router.push(ROUTES.DASHBOARD_MEMORY_DOCUMENT(result.document.id));
            return;
        }
        setBusy(false);
        setProblem(result.problem);
    };

    return (
        <Dialog open onOpenChange={close}>
            <DialogContent>
                <form data-testid="new-company-document-dialog" onSubmit={create}>
                    <DialogHeader>
                        <DialogTitle className="text-lg font-semibold text-text dark:text-text-dark">
                            {t('new')}
                        </DialogTitle>
                        <DialogDescription>{t('newIntro')}</DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-4">
                        <CompanyDocumentTypeField value={type} onChange={setType} disabled={busy} />
                        <Input
                            label={t('titleLabel')}
                            data-testid="new-company-document-title"
                            value={title}
                            maxLength={COMPANY_DOCUMENT_LIMITS.title}
                            disabled={busy}
                            autoFocus
                            required
                            onChange={(event) => setTitle(event.target.value)}
                        />
                        <Textarea
                            label={t('descriptionLabel')}
                            value={description}
                            rows={2}
                            maxLength={COMPANY_DOCUMENT_LIMITS.description}
                            disabled={busy}
                            onChange={(event) => setDescription(event.target.value)}
                        />
                        {problem ? (
                            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                                {problem === 'conflict' ? t('errorFailed') : t(problem)}
                            </p>
                        ) : null}
                    </div>
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={close}
                        >
                            {t('cancel')}
                        </Button>
                        <Button
                            type="submit"
                            size="sm"
                            loading={busy}
                            disabled={!canCreate}
                            data-testid="new-company-document-create"
                        >
                            {t('create')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
