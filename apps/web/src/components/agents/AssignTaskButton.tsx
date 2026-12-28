'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { AssignTaskDialog } from './AssignTaskDialog';

export interface AssignableAgent {
    id: string;
    name: string;
    isPaused: boolean;
}

export function AssignTaskButton({
    agent,
    className,
}: {
    agent: AssignableAgent;
    className?: string;
}) {
    const t = useTranslations('dashboard.agentsPage.work');
    const [isOpen, setIsOpen] = useState(false);
    return (
        <>
            <Button
                type="button"
                size="sm"
                variant="secondary"
                className={className}
                onClick={() => setIsOpen(true)}
            >
                {t('assignTask')}
            </Button>
            {isOpen ? <AssignTaskDialog agent={agent} onClose={() => setIsOpen(false)} /> : null}
        </>
    );
}
