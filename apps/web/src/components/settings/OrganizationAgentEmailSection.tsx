'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { Mail } from 'lucide-react';
import { loadOrganizationSendPolicyAction } from '@/app/actions/settings/organization-agent-email';
import { useSettingsRead } from '@/lib/hooks/use-settings-read';
import { cn } from '@/lib/utils';
import { OrganizationAgentEmailReadFailed } from './OrganizationAgentEmailReadFailed';
import { OrganizationAgentMailList } from './OrganizationAgentMailList';
import { OrganizationSendPolicyForm } from './OrganizationSendPolicyForm';

interface Props {
    organizationSlug: string;
}

/**
 * The rules every Agent of one organization sends e-mail by, and which of the
 * person's Agents follow them. The server applies the rules when a message is
 * sent; this section only changes them.
 *
 * Give it a `key` per organization, so nothing typed for one is saved for another.
 */
export function OrganizationAgentEmailSection({ organizationSlug }: Props) {
    const t = useTranslations('organizations.settings.agentEmail');
    const titleId = useId();

    return (
        <section
            aria-labelledby={titleId}
            className={cn(
                'rounded-lg border overflow-hidden',
                'bg-card dark:bg-card-primary-dark/30',
                'border-card-border dark:border-border-secondary-dark',
                'text-text dark:text-text-dark',
            )}
            data-testid="organization-agent-email"
        >
            <div className="border-b border-card-border px-5 py-3.5 dark:border-border-secondary-dark">
                <div className="flex items-center gap-2">
                    <Mail className="h-4 w-4 text-primary" aria-hidden="true" />
                    <h3 id={titleId} className="text-sm font-semibold">
                        {t('title')}
                    </h3>
                </div>
                <p className="mt-0.5 text-xs text-text-muted dark:text-text-muted-dark">
                    {t('subtitle')}
                </p>
            </div>
            <div className="space-y-6 p-5">
                <SendPolicy organizationSlug={organizationSlug} />
                <OrganizationAgentMailList organizationSlug={organizationSlug} />
            </div>
        </section>
    );
}

function SendPolicy({ organizationSlug }: Props) {
    const t = useTranslations('organizations.settings');
    const { answer, readAgain } = useSettingsRead(() =>
        loadOrganizationSendPolicyAction(organizationSlug),
    );

    if (answer === null) {
        return (
            <p role="status" className="text-sm text-text-muted dark:text-text-muted-dark">
                {t('loading')}
            </p>
        );
    }
    if (!answer.ok) {
        return (
            <OrganizationAgentEmailReadFailed
                text={t('agentEmail.loadFailed')}
                onRetry={readAgain}
                testId="organization-send-policy-failed"
            />
        );
    }
    return (
        <OrganizationSendPolicyForm organizationSlug={organizationSlug} initialView={answer.view} />
    );
}
