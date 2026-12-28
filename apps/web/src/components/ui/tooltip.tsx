'use client';

import { type ReactNode, useRef, useState } from 'react';
import { cn } from '@/lib/utils/cn';

interface TooltipProps {
    content: string;
    children: ReactNode;
    position?: 'top' | 'bottom' | 'right' | 'left';
    /**
     * Where a tooltip above or below its button stands. `end` is for the last button of a row: a
     * centred tooltip there is cut off, and makes its row wider than the page even while hidden.
     */
    align?: 'center' | 'end';
}

const CENTERED = 'left-1/2 -translate-x-1/2';

export function Tooltip({ content, children, position = 'top', align = 'center' }: TooltipProps) {
    const across = align === 'end' ? 'end-0' : CENTERED;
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
                    visible ? 'opacity-100' : 'opacity-0',
                    position === 'top' && ['bottom-full mb-2', across],
                    position === 'bottom' && ['top-full mt-2', across],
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
