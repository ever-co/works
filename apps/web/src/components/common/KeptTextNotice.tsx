'use client';

import { useTranslations } from 'next-intl';
import { CompanyDocumentNotice } from '@/components/memory/company-documents/CompanyDocumentNotice';
import { Button } from '@/components/ui/button';

interface KeptTextNoticeProps {
    testId: string;
    onDiscard: () => void;
    disabled?: boolean;
}

/** Above a form or an editor that shows a text an earlier visit left unsaved (`useKeptText`). */
export function KeptTextNotice({ testId, onDiscard, disabled }: KeptTextNoticeProps) {
    const t = useTranslations('dashboard.memoryPage.companyDocument');
    return (
        <CompanyDocumentNotice
            testId={testId}
            tone="warning"
            actions={
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="border border-border dark:border-border-dark"
                    disabled={disabled}
                    onClick={onDiscard}
                >
                    {t('discardKept')}
                </Button>
            }
        >
            {t('kept')}
        </CompanyDocumentNotice>
    );
}
