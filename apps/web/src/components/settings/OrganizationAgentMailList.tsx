'use client';

import { useTranslations } from 'next-intl';
import { listOrganizationAgentMailAction } from '@/app/actions/settings/organization-agent-email';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { useSettingsRead } from '@/lib/hooks/use-settings-read';
import type { OrganizationAgentMailRow } from '@/lib/organization-email-policy';
import { buildWorkspaceHref } from '@/lib/workspace-scope';
import { OrganizationAgentEmailReadFailed } from './OrganizationAgentEmailReadFailed';

interface Props {
    organizationSlug: string;
}

/** The person's Agents in the organization: which follow its e-mail rules, which have their own. */
export function OrganizationAgentMailList({ organizationSlug }: Props) {
    const t = useTranslations('organizations.settings.agentEmail.agents');
    return (
        <div className="space-y-2 border-t border-card-border pt-5 dark:border-border-secondary-dark">
            <div>
                <h4 className="text-sm font-medium">{t('title')}</h4>
                <p className="text-xs text-muted-foreground">{t('hint')}</p>
            </div>
            <AgentRows organizationSlug={organizationSlug} />
        </div>
    );
}

function AgentRows({ organizationSlug }: Props) {
    const t = useTranslations('organizations.settings');
    const { answer, readAgain } = useSettingsRead(() =>
        listOrganizationAgentMailAction(organizationSlug),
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
                text={t('agentEmail.agents.loadFailed')}
                onRetry={readAgain}
                testId="organization-agent-mail-failed"
            />
        );
    }
    if (answer.agents.length === 0) {
        return (
            <p className="text-sm text-text-muted dark:text-text-muted-dark">
                {t('agentEmail.agents.empty')}
            </p>
        );
    }
    return (
        <ul
            className="max-h-80 divide-y divide-border overflow-y-auto dark:divide-border-dark"
            data-testid="organization-agent-mail-list"
        >
            {answer.agents.map((agent) => (
                <AgentRow key={agent.id} agent={agent} organizationSlug={organizationSlug} />
            ))}
        </ul>
    );
}

function AgentRow({ agent, organizationSlug }: Props & { agent: OrganizationAgentMailRow }) {
    const inbox = buildWorkspaceHref(
        { kind: 'organization', slug: organizationSlug },
        ROUTES.DASHBOARD_AGENT_INBOX(agent.id),
    );
    return (
        <li className="flex flex-col gap-0.5 py-2 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <Link href={inbox} dir="auto" className="min-w-0 truncate text-primary hover:underline">
                {agent.name}
            </Link>
            <RuleOfAgent agent={agent} />
        </li>
    );
}

function RuleOfAgent({ agent }: { agent: OrganizationAgentMailRow }) {
    const t = useTranslations('organizations.settings.agentEmail');
    const className = 'text-xs text-text-secondary sm:text-end dark:text-text-secondary-dark';
    if (agent.ownMode === null) {
        return <span className={className}>{t('agents.followsRules')}</span>;
    }
    const mode = t(`mode.${agent.ownMode}`);
    if (agent.hasOwnLimits) {
        return <span className={className}>{t('agents.ownModeAndLimits', { mode })}</span>;
    }
    return <span className={className}>{t('agents.ownMode', { mode })}</span>;
}
