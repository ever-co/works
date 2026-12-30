'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { LogOut, MoreHorizontal } from 'lucide-react';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { LeaveWorkDialog } from './members/LeaveWorkDialog';

interface WorkHeaderMenuProps {
    workId: string;
    workName: string;
}

/** The header's menu on a Work somebody shared with this person. The Owner has nothing in it. */
export function WorkHeaderMenu({ workId, workName }: WorkHeaderMenuProps) {
    const t = useTranslations('dashboard.workDetail.leave');
    const [isLeaveOpen, setIsLeaveOpen] = useState(false);

    return (
        <div className="shrink-0">
            <DropdownMenu>
                <DropdownMenuTrigger
                    className="h-6 w-6 rounded text-text-muted hover:bg-surface-secondary hover:text-text dark:text-text-muted-dark dark:hover:bg-surface-secondary-dark dark:hover:text-text-dark transition-colors"
                    aria-label={t('menu')}
                >
                    <MoreHorizontal className="h-4 w-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="min-w-[10rem]">
                    <DropdownMenuItem
                        onClick={() => setIsLeaveOpen(true)}
                        className="gap-2 text-xs text-danger"
                    >
                        <LogOut className="h-3.5 w-3.5 rtl:-scale-x-100" />
                        {t('action')}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <LeaveWorkDialog
                workId={workId}
                workName={workName}
                open={isLeaveOpen}
                onOpenChange={setIsLeaveOpen}
            />
        </div>
    );
}
