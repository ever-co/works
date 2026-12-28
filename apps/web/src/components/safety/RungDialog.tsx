'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { isTypedName } from './ladder.shared';

/**
 * The question before a rung gets looser. Where the agents end up doing the work without asking,
 * the name of the kind of work has to be typed.
 */
export function RungDialog({
    title,
    confirmLabel,
    nameToType,
    saving,
    onConfirm,
    onCancel,
    children,
}: {
    title: string;
    confirmLabel: string;
    nameToType: string | null;
    saving: boolean;
    onConfirm: () => void;
    onCancel: () => void;
    children: ReactNode;
}) {
    const t = useTranslations('dashboard.settings.safety.promote');
    const [typed, setTyped] = useState('');
    const isNameGiven = nameToType === null || isTypedName(typed, nameToType);

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!isNameGiven) return;
        if (saving) return;
        onConfirm();
    };

    return (
        <Dialog open onOpenChange={(open) => !open && onCancel()}>
            <DialogContent>
                <DialogClose onClose={onCancel} />
                <form onSubmit={submit} data-testid="rung-dialog">
                    <DialogHeader>
                        <DialogTitle className="pe-6 text-lg font-semibold text-text dark:text-text-dark">
                            {title}
                        </DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 text-sm text-text dark:text-text-dark">
                        {children}
                        {nameToType !== null && (
                            <label className="block space-y-1">
                                <span>{t('typeName', { name: nameToType })}</span>
                                <input
                                    value={typed}
                                    onChange={(event) => setTyped(event.target.value)}
                                    autoComplete="off"
                                    spellCheck={false}
                                    data-testid="rung-dialog-name"
                                    className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 dark:border-border-dark dark:bg-surface-dark"
                                />
                            </label>
                        )}
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="secondary" onClick={onCancel}>
                            {t('cancel')}
                        </Button>
                        <Button
                            type="submit"
                            disabled={!isNameGiven}
                            loading={saving}
                            data-testid="rung-dialog-confirm"
                        >
                            {confirmLabel}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
