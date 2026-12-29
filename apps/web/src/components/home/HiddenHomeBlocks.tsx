'use client';

import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { HomeHideableBlockId } from '@ever-works/contracts';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';
import { useHomeBlockNames, useHomeBlocks } from './home-blocks';

/** The end of Home: what the person has hidden, each block with a way back. Nothing when nothing is hidden. */
export function HiddenHomeBlocks() {
    const blocks = useHomeBlocks();
    if (!blocks || blocks.hidden.length === 0) return null;
    return <HiddenBlockList hidden={blocks.hidden} onShow={blocks.show} />;
}

interface HiddenBlockListProps {
    hidden: readonly HomeHideableBlockId[];
    onShow: (blockIds: readonly HomeHideableBlockId[]) => void;
}

function HiddenBlockList({ hidden, onShow }: HiddenBlockListProps) {
    const t = useTranslations('dashboard.home.hideBlocks');
    const names = useHomeBlockNames();
    const [open, setOpen] = useState(false);
    const listId = useId();
    const severalHidden = hidden.length > 1;

    return (
        <div className="mt-8" data-testid="home-hidden-blocks">
            <button
                type="button"
                aria-expanded={open}
                aria-controls={listId}
                onClick={() => setOpen((value) => !value)}
                className="inline-flex min-h-7 items-center gap-2 rounded-md text-sm font-medium text-text-secondary hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-text-secondary-dark dark:hover:text-text-dark"
            >
                <ChevronDown
                    aria-hidden="true"
                    className={cn(
                        'h-4 w-4 transition-transform',
                        !open && '-rotate-90 rtl:rotate-90',
                    )}
                />
                {t('showHidden', { count: hidden.length })}
            </button>
            <div id={listId} hidden={!open} className="mt-3 max-w-md">
                <ul className="divide-y divide-border/40 rounded-xl border border-card-border bg-card dark:divide-white/6 dark:border-white/8 dark:bg-card-primary-dark/60">
                    {hidden.map((blockId) => (
                        <li
                            key={blockId}
                            className="flex items-center justify-between gap-3 px-4 py-2 text-sm text-text dark:text-text-dark"
                        >
                            <span className="min-w-0">{names[blockId]}</span>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={t('showOne', { block: names[blockId] })}
                                onClick={() => onShow([blockId])}
                            >
                                {t('show')}
                            </Button>
                        </li>
                    ))}
                </ul>
                {severalHidden ? (
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="mt-3"
                        onClick={() => onShow(hidden)}
                    >
                        {t('showAll')}
                    </Button>
                ) : null}
            </div>
        </div>
    );
}
