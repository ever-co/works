'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ImportAgentDialog } from './ImportAgentDialog';

/** **Import Agent**, beside the button that creates one by hand. */
export function ImportAgentButton() {
    const t = useTranslations('dashboard.agentsPage.transfer');
    const [isOpen, setIsOpen] = useState(false);

    return (
        <>
            <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 border border-border dark:border-border-dark"
                onClick={() => setIsOpen(true)}
                data-testid="agents-import"
            >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {t('import')}
            </Button>
            {isOpen && <ImportAgentDialog onClose={() => setIsOpen(false)} />}
        </>
    );
}
