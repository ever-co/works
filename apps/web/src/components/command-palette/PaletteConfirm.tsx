'use client';

import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import type { PaletteConfirmation } from './registry/types';

interface PaletteConfirmProps {
    confirmation: PaletteConfirmation;
    cancelLabel: string;
    isBusy: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

/**
 * The question before a command changes anything (AW-01 spec §6.9). `Enter` says yes and `Esc`
 * goes back without acting.
 */
export function PaletteConfirm({
    confirmation,
    cancelLabel,
    isBusy,
    onConfirm,
    onCancel,
}: PaletteConfirmProps) {
    const titleId = useId();
    const bodyId = useId();
    const confirmRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        confirmRef.current?.focus();
    }, []);

    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        // The Enter that chose the target may still be held down: it is no answer to this question.
        const isHeldEnter = event.key === 'Enter' && event.repeat;
        if (isHeldEnter) {
            event.preventDefault();
            return;
        }
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onCancel();
    };

    return (
        <div
            role="group"
            aria-labelledby={titleId}
            aria-describedby={bodyId}
            data-testid="command-palette-confirm"
            onKeyDown={onKeyDown}
            className="flex flex-col gap-4 p-4 md:p-6"
        >
            <div className="flex flex-col gap-1.5">
                <p
                    id={titleId}
                    className="break-words text-base font-semibold text-text dark:text-text-dark"
                >
                    {confirmation.title}
                </p>
                <p
                    id={bodyId}
                    className="text-sm text-text-secondary dark:text-text-secondary-dark"
                >
                    {confirmation.body}
                </p>
            </div>
            <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
                <Button
                    variant="secondary"
                    onClick={onCancel}
                    disabled={isBusy}
                    data-testid="command-palette-confirm-cancel"
                >
                    {cancelLabel}
                </Button>
                <Button
                    ref={confirmRef}
                    onClick={onConfirm}
                    loading={isBusy}
                    data-testid="command-palette-confirm-action"
                >
                    {confirmation.action}
                </Button>
            </div>
        </div>
    );
}
