'use client';

import { ClipboardList } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/lib/constants';

/** The way to the Project form. Shown only where the installation creates Projects. */
export function CreateProjectButton() {
    const t = useTranslations('dashboard.workCreation.project');

    return (
        <Button
            href={ROUTES.DASHBOARD_PROJECT_NEW}
            variant="secondary"
            size="sm"
            className="gap-1.5"
        >
            <ClipboardList className="w-3.5 h-3.5" />
            {t('open')}
        </Button>
    );
}
