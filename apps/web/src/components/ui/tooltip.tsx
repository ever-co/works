'use client';

import { type ReactNode, useRef, useState } from 'react';
import { cn } from '@/lib/utils/cn';

interface TooltipProps {
    content: string;
    children: ReactNode;
    position?: 'top' | 'bottom' | 'right' | 'left';
    /**
     * Above or below a button at the end of a row: `end` keeps the hint inside the row. Even while it is invisible,
     * a centred one makes a page with hidden overflow wider, and the next focus moves that page sideways.
     */
    align?: 'center' | 'end';
    /** True while the button shows something of its own there: a hint would lie half behind it. */
    isOff?: boolean;
}

export function Tooltip({
    content,
    children,
    position = 'top',
    align = 'center',
    isOff = false,
}: TooltipProps) {
    const [visible, setVisible] = useState(false);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const handleMouseEnter = () => {
        if (timerRef.current) clearTimeout(timerRef.current);
        setVisible(true);
    };

    const handleMouseLeave = () => {
        if (timerRef.current) clearTimeout(timerRef.current);
        setVisible(false);
    };

    const isShown = visible && !isOff;
    const isAboveOrBelow = position === 'top' || position === 'bottom';

    return (
        <span
            className="relative inline-flex"
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
        >
            {children}
            <span
                className={cn(
                    'pointer-events-none absolute z-50',
                    'px-2 py-1 rounded-sm text-xs leading-tight max-w-56 w-max text-center',
                    'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900',
                    'transition-opacity duration-150',
                    isShown ? 'opacity-100' : 'opacity-0',
                    position === 'top' && 'bottom-full mb-2',
                    position === 'bottom' && 'top-full mt-2',
                    isAboveOrBelow && align === 'center' && 'left-1/2 -translate-x-1/2',
                    isAboveOrBelow && align === 'end' && 'end-0',
                    position === 'right' && 'start-full top-1/2 -translate-y-1/2 ms-2',
                    position === 'left' && 'end-full top-1/2 -translate-y-1/2 me-2',
                )}
                role="tooltip"
            >
                {content}
            </span>
        </span>
    );
}
