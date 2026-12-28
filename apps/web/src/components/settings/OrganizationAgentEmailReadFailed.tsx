'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

interface Props {
    text: string;
    onRetry: () => void;
    testId: string;
}

/** A part of the Agent e-mail section that could not be read, with a way to read it again. */
export function OrganizationAgentEmailReadFailed({ text, onRetry, testId }: Props) {
    const t = useTranslations('organizations.settings.agentEmail');
    return (
        <div role="alert" className="flex flex-wrap items-center gap-3" data-testid={testId}>
            <p className="text-sm text-danger">{text}</p>
            <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
                {t('retry')}
            </Button>
        </div>
    );
}
