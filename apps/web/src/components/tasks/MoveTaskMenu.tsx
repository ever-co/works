'use client';

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useTranslations } from 'next-intl';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils/cn';
import type { TaskStatus } from '@/lib/api/tasks';

const TRIGGER_CLASS =
    'flex w-fit justify-start whitespace-nowrap text-start text-[10px] text-text-muted hover:text-primary underline';

/** What opened the menu. A key goes to its first or last choice, the pointer to none. */
type Opener = 'pointer' | 'Enter' | 'ArrowDown' | 'ArrowUp';

interface MoveTaskMenuProps {
    targets: readonly TaskStatus[];
    disabled: boolean;
    onMove: (to: TaskStatus) => void;
}

/**
 * The statuses a card can move to. A full board has 350 cards, and a menu on each of them makes
 * the board three times slower to appear, so a card gets its menu when it is first asked for.
 */
export function MoveTaskMenu(props: MoveTaskMenuProps) {
    const t = useTranslations('dashboard.tasksPage');
    const [opener, setOpener] = useState<Opener | null>(null);

    if (opener !== null) {
        return <OpenedMoveTaskMenu {...props} opener={opener} />;
    }

    const handleClick = (event: MouseEvent) => {
        const pressedByKey = event.detail === 0;
        if (pressedByKey) {
            setOpener('Enter');
            return;
        }
        setOpener('pointer');
    };

    const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        setOpener(event.key);
    };

    return (
        <div className="relative inline-block text-start w-full">
            <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={false}
                onClick={handleClick}
                onKeyDown={handleKeyDown}
                className={cn('items-center', TRIGGER_CLASS)}
            >
                {t('board.moveTo')}
            </button>
        </div>
    );
}

function OpenedMoveTaskMenu({
    targets,
    disabled,
    onMove,
    opener,
}: MoveTaskMenuProps & { opener: Opener }) {
    const t = useTranslations('dashboard.tasksPage');
    const triggerRef = useRef<HTMLDivElement>(null);
    const openedRef = useRef(false);

    // The click that asked for the menu came before the menu was there to hear it.
    useLayoutEffect(() => {
        if (openedRef.current) return;
        openedRef.current = true;
        const trigger = triggerRef.current?.querySelector('button');
        if (opener === 'pointer') {
            trigger?.click();
            return;
        }
        trigger?.dispatchEvent(new window.KeyboardEvent('keydown', { key: opener, bubbles: true }));
    }, [opener]);

    return (
        <DropdownMenu>
            {/* The menu would open as soon as the mouse is pressed, and a drag that starts on the
                word could not move the card. Without the press it opens on the click. */}
            <div ref={triggerRef} onPointerDownCapture={(event) => event.stopPropagation()}>
                <DropdownMenuTrigger className={TRIGGER_CLASS}>
                    {t('board.moveTo')}
                </DropdownMenuTrigger>
            </div>
            <DropdownMenuContent side="top">
                {targets.map((to) => (
                    <DropdownMenuItem key={to} asChild disabled={disabled} className="text-xs">
                        <button type="button" data-status={to} onClick={() => onMove(to)}>
                            {t(`status.${to}`)}
                        </button>
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
