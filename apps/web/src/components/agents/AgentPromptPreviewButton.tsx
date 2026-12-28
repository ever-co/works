'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Dialog, DialogPanel, DialogTitle, Transition, TransitionChild } from '@headlessui/react';
import { Eye, X } from 'lucide-react';
import type { AgentPromptPreview } from '@ever-works/contracts';
import { previewAgentPromptAction } from '@/app/actions/agents';
import { Button } from '@/components/ui/button';
import { AgentPromptPreviewContent } from './AgentPromptPreviewContent';

interface Props {
    agentId: string;
}

/**
 * Shows what "Run now" would send, in a panel at the side. Each opening builds
 * it anew, so it holds the instructions as they are saved at that moment.
 */
export function AgentPromptPreviewButton({ agentId }: Props) {
    const t = useTranslations('dashboard.agentsPage.promptPreview');
    const [isOpen, setIsOpen] = useState(false);
    const [preview, setPreview] = useState<AgentPromptPreview | null>(null);
    const [isLoading, startLoading] = useTransition();

    const load = () => {
        setPreview(null);
        startLoading(async () => {
            const result = await previewAgentPromptAction(agentId).catch(() => null);
            if (result?.ok) setPreview(result.preview);
        });
    };
    const open = () => {
        setIsOpen(true);
        load();
    };
    const close = () => setIsOpen(false);

    return (
        <>
            <Button
                variant="secondary"
                size="sm"
                onClick={open}
                className="gap-1.5 px-2.5 py-1 text-xs"
                data-testid="agent-prompt-preview"
            >
                <Eye className="h-3.5 w-3.5" />
                {t('open')}
            </Button>
            <Transition show={isOpen}>
                <Dialog onClose={close} className="relative z-50">
                    <TransitionChild
                        enter="ease-out duration-300"
                        enterFrom="opacity-0"
                        enterTo="opacity-100"
                        leave="ease-in duration-200"
                        leaveFrom="opacity-100"
                        leaveTo="opacity-0"
                    >
                        <div className="fixed inset-0 bg-black/50 dark:bg-black/70" />
                    </TransitionChild>
                    <div className="fixed inset-0 overflow-hidden">
                        <div className="pointer-events-none fixed inset-y-0 end-0 flex max-w-full sm:ps-10">
                            <TransitionChild
                                enter="transform transition ease-in-out duration-300"
                                enterFrom="translate-x-full rtl:-translate-x-full"
                                enterTo="translate-x-0"
                                leave="transform transition ease-in-out duration-200"
                                leaveFrom="translate-x-0"
                                leaveTo="translate-x-full rtl:-translate-x-full"
                            >
                                <DialogPanel className="pointer-events-auto w-screen sm:w-[560px]">
                                    <div
                                        className="flex h-full flex-col overflow-y-auto bg-white shadow-xl dark:bg-surface-dark"
                                        data-testid="agent-prompt-preview-panel"
                                    >
                                        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-white/90 px-4 pb-3 pt-4 backdrop-blur sm:px-6 dark:border-border-dark dark:bg-surface-dark/90">
                                            <DialogTitle
                                                tabIndex={-1}
                                                autoFocus
                                                className="text-base font-semibold text-text outline-none dark:text-text-dark"
                                            >
                                                {t('title')}
                                            </DialogTitle>
                                            <button
                                                type="button"
                                                onClick={close}
                                                aria-label={t('close')}
                                                className="rounded-md p-2 text-text-secondary transition-colors hover:bg-surface hover:text-text dark:text-text-secondary-dark dark:hover:bg-surface-secondary-dark dark:hover:text-text-dark"
                                            >
                                                <X className="h-5 w-5" aria-hidden="true" />
                                            </button>
                                        </div>
                                        <AgentPromptPreviewContent
                                            preview={preview}
                                            isLoading={isLoading}
                                            onRetry={load}
                                        />
                                    </div>
                                </DialogPanel>
                            </TransitionChild>
                        </div>
                    </div>
                </Dialog>
            </Transition>
        </>
    );
}
