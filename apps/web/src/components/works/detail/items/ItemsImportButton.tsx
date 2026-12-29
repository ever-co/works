'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';
import { ItemImportWizard } from './ItemImportWizard';
import { useItemFileSwitch } from './use-item-file-switch';

interface ItemsImportButtonProps {
    workId: string;
}

/**
 * Import button + wizard launcher for the items page (EW-533 Phase 2).
 * Renders nothing while the import is switched off, so the gate is invisible
 * until a directory admin opts in via the "Item Import & Export" section under
 * Settings. When the settings could not be read the button stays, and a click
 * asks again before the wizard opens.
 */
export function ItemsImportButton({ workId }: ItemsImportButtonProps) {
    const t = useTranslations('dashboard.workDetail.items.import');
    const { state, askAgain } = useItemFileSwitch(workId, 'import');
    const [isAsking, setIsAsking] = useState(false);
    const [isOpen, setIsOpen] = useState(false);

    if (state === null || state === 'off') {
        return null;
    }

    const handleClick = async () => {
        if (state === 'on') {
            setIsOpen(true);
            return;
        }
        setIsAsking(true);
        const read = await askAgain();
        setIsAsking(false);
        if (read === 'on') {
            setIsOpen(true);
        }
        if (read === 'unknown') {
            toast.error(t('errors.unavailable'));
        }
    };

    return (
        <>
            <Button
                variant="secondary"
                onClick={handleClick}
                loading={isAsking}
                className={cn('inline-flex items-center gap-2 whitespace-nowrap', 'text-sm')}
            >
                <Upload className="w-4 h-4" />
                {t('button')}
            </Button>
            <ItemImportWizard workId={workId} isOpen={isOpen} onClose={() => setIsOpen(false)} />
        </>
    );
}
