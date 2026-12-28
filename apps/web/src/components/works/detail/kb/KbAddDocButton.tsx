'use client';

import { useCallback, useState, useTransition, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import type { KbDocumentClass } from '@ever-works/contracts';
import { useRouter } from '@/i18n/navigation';
import { cn } from '@/lib/utils/cn';
import { ROUTES } from '@/lib/constants';
import { encodeAddressPath } from '@/lib/utils/address-part';
import { Button, type ButtonProps } from '@/components/ui/button';
import { createKbDocumentAction } from '@/app/actions/works/kb-document';
import { KbAddDocModal, type KbAddDocResult } from './KbAddDocModal';

/** What a starter card already knows about the document it offers to write. */
export interface KbDocumentStarter {
    readonly class: KbDocumentClass;
    readonly title: string;
    /** Markdown outline the new document opens with. */
    readonly body: string;
}

interface KbAddDocButtonProps {
    workId: string;
    /** The class the dialog opens on. Without it: free-form notes. */
    initialClass?: KbDocumentClass;
    starter?: KbDocumentStarter;
    /** Runs once the document is saved, before its page opens. */
    onCreated?: () => void;
    variant?: ButtonProps['variant'];
    className?: string;
    testId?: string;
    /** Id of the text that says which document this button starts, where several stand together. */
    describedBy?: string;
    children?: ReactNode;
}

/** The outline belongs to its class: another class picked in the dialog starts empty. */
function starterBodyFor(
    starter: KbDocumentStarter | undefined,
    chosenClass: KbDocumentClass,
): string | undefined {
    if (starter?.class !== chosenClass) return undefined;
    return starter.body;
}

/**
 * EW-641 KB workbench follow-up — "New document" entry point of the KB
 * workbench: above the tree, and on the starter cards of an empty KB.
 *
 * Holds the open/closed state for `KbAddDocModal`, runs the
 * `createKbDocumentAction` server action, and routes the user to the
 * freshly-minted doc's editor route on success. The `useRouter` hook
 * comes from `@/i18n/navigation` so the push keeps the active locale
 * prefix on the catch-all KB route.
 */
export function KbAddDocButton({
    workId,
    initialClass,
    starter,
    onCreated,
    variant,
    className,
    testId = 'kb-add-doc-button',
    describedBy,
    children,
}: KbAddDocButtonProps) {
    const t = useTranslations('dashboard.workDetail.kb.addDoc');
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    const onConfirm = useCallback(
        (result: KbAddDocResult) => {
            setError(null);
            startTransition(async () => {
                // Without the catch a lost connection takes the whole page away,
                // and with it what the person typed.
                const unanswered: Awaited<ReturnType<typeof createKbDocumentAction>> = {
                    success: false,
                };
                const outcome = await createKbDocumentAction({
                    workId,
                    class: result.targetClass,
                    title: result.title,
                    description: result.description.length > 0 ? result.description : null,
                    tags: result.tags,
                    body: starterBodyFor(starter, result.targetClass),
                }).catch(() => unanswered);
                if (outcome.success && outcome.data) {
                    setOpen(false);
                    onCreated?.();
                    // Land the user inside the Tiptap editor for the new
                    // doc. `useRouter` from `@/i18n/navigation` preserves
                    // the active locale prefix.
                    router.push(
                        `${ROUTES.DASHBOARD_WORK_KB(workId)}/${encodeAddressPath(outcome.data.path)}`,
                    );
                } else {
                    setError(outcome.error ?? t('errorFallback'));
                }
            });
        },
        [onCreated, router, starter, t, workId],
    );

    const onCancel = useCallback(() => {
        if (pending) return;
        setOpen(false);
        setError(null);
    }, [pending]);

    return (
        <>
            <Button
                type="button"
                data-testid={testId}
                aria-describedby={describedBy}
                onClick={() => setOpen(true)}
                size="sm"
                variant={variant}
                className={cn('inline-flex items-center gap-1', className)}
            >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                {children ?? t('button')}
            </Button>
            {open ? (
                <KbAddDocModal
                    workId={workId}
                    initialClass={starter?.class ?? initialClass}
                    initialTitle={starter?.title}
                    onConfirm={onConfirm}
                    onCancel={onCancel}
                    busy={pending}
                    error={error}
                />
            ) : null}
        </>
    );
}
