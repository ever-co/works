'use client';

import type { FormEvent, ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Button, type ButtonProps } from '@/components/ui/button';

interface ModelAccountDialogProps {
    title: string;
    submitLabel: string;
    submitVariant?: ButtonProps['variant'];
    submitDisabled?: boolean;
    pending: boolean;
    /** Why the last try did not work. The dialog stays open with what was typed. */
    error: string | null;
    /** Another way on, beside the main button, when the last try did not work. */
    alternative?: { label: string; onClick: () => void } | null;
    onSubmit: () => void;
    onClose: () => void;
    children: ReactNode;
}

/** The frame the account dialogs share. While the server works on the change it cannot be closed. */
export function ModelAccountDialog({
    title,
    submitLabel,
    submitVariant = 'primary',
    submitDisabled = false,
    pending,
    error,
    alternative = null,
    onSubmit,
    onClose,
    children,
}: ModelAccountDialogProps) {
    const t = useTranslations('dashboard.settings.models');

    const close = () => {
        if (!pending) onClose();
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();
        const isBlocked = pending || submitDisabled;
        if (!isBlocked) onSubmit();
    };

    return (
        <Dialog open onOpenChange={(open) => !open && close()}>
            <DialogContent>
                <DialogClose onClose={close} />
                <DialogHeader>
                    <DialogTitle className="pe-8 text-lg font-semibold text-text dark:text-text-dark break-words">
                        {title}
                    </DialogTitle>
                </DialogHeader>
                <form onSubmit={submit} className="space-y-4" noValidate>
                    {children}
                    {error && (
                        <p
                            role="alert"
                            className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger"
                        >
                            {error}
                        </p>
                    )}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={close} disabled={pending}>
                            {t('actions.cancel')}
                        </Button>
                        {alternative && (
                            <Button
                                type="button"
                                variant="secondary"
                                onClick={alternative.onClick}
                                disabled={pending || submitDisabled}
                                data-testid="model-account-alternative"
                            >
                                {alternative.label}
                            </Button>
                        )}
                        <Button
                            type="submit"
                            variant={submitVariant}
                            loading={pending}
                            disabled={pending || submitDisabled}
                            data-testid="model-account-submit"
                        >
                            {submitLabel}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
