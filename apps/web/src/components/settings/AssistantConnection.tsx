'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Bot, Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useWorkspaceScope } from '@/lib/hooks/use-workspace-scope';
import { PERSONAL_SCOPE_SENTINEL, type WorkspaceScope } from '@/lib/workspace-scope';
import { EverHostLink } from './EverHostLink';

/** The headers `apps/mcp` reads: the key, and the Organization the connection works in. */
const KEY_HEADER = 'x-ever-works-jwt';
const SCOPE_HEADER = 'x-ever-works-scope';
/** Stands for the key wherever the real one is not known. A value to replace, so it is not translated. */
const KEY_PLACEHOLDER = 'YOUR_API_KEY';
const ASSISTANT_GUIDE_URL = 'https://docs.ever.works/guides/mcp-server-setup';

const CODE_CLASS =
    'text-xs font-mono bg-surface-secondary dark:bg-surface-secondary-dark rounded-lg text-text dark:text-text-dark';

function organizationSlugOf(workspace: WorkspaceScope | null): string | null {
    if (workspace?.kind !== 'organization') return null;
    return workspace.slug;
}

function configText(serverUrl: string, key: string, organizationSlug: string | null): string {
    const headers: Record<string, string> = { [KEY_HEADER]: key };
    if (organizationSlug) {
        headers[SCOPE_HEADER] = organizationSlug;
    }
    const server = { type: 'http', url: serverUrl, headers };
    return JSON.stringify({ mcpServers: { 'ever-works': server } }, null, 2);
}

interface AssistantConfigProps {
    serverUrl: string;
    /** The key that was just created. Known only while its dialog is open; never kept. */
    apiKey?: string;
}

/** The configuration a person pastes into their assistant, with the button that copies it. */
export function AssistantConfig({ serverUrl, apiKey }: AssistantConfigProps) {
    const t = useTranslations('dashboard.settings.apiKeys.assistant');
    const organizationSlug = organizationSlugOf(useWorkspaceScope());
    const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
    const config = configText(serverUrl, apiKey ?? KEY_PLACEHOLDER, organizationSlug);
    const isCopied = copyState === 'copied';
    const CopyIcon = isCopied ? Check : Copy;

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(config);
            setCopyState('copied');
            setTimeout(() => setCopyState('idle'), 2000);
        } catch {
            setCopyState('failed');
        }
    };

    return (
        <div className="space-y-2">
            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                {apiKey ? t('keyFilledIn') : t('keyPlaceholder', { placeholder: KEY_PLACEHOLDER })}
            </p>
            <pre
                dir="ltr"
                role="region"
                tabIndex={0}
                aria-label={t('configLabel')}
                className={`${CODE_CLASS} p-3 overflow-x-auto whitespace-pre`}
            >
                {config}
            </pre>
            <p className="text-xs text-text-muted dark:text-text-muted-dark">
                {organizationSlug
                    ? t('organization', {
                          slug: organizationSlug,
                          header: SCOPE_HEADER,
                          personal: PERSONAL_SCOPE_SENTINEL,
                      })
                    : t('personal')}
            </p>
            <Button type="button" variant="secondary" size="sm" onClick={copy}>
                <CopyIcon className="w-4 h-4" aria-hidden />
                {isCopied ? t('copied') : t('copy')}
            </Button>
            <span role="status" className="sr-only">
                {isCopied && t('copied')}
            </span>
            {copyState === 'failed' && (
                <p role="alert" className="text-xs text-danger">
                    {t('copyFailed')}
                </p>
            )}
        </div>
    );
}

/** Settings, API Keys: how to connect the assistant a person already uses. */
export function AssistantConnectionCard({ serverUrl }: { serverUrl: string }) {
    const t = useTranslations('dashboard.settings.apiKeys.assistant');

    return (
        <section
            aria-labelledby="assistant-connection-title"
            className="space-y-3 rounded-lg border border-border dark:border-border-dark p-4"
        >
            <h3
                id="assistant-connection-title"
                className="flex items-center gap-2 text-sm font-semibold text-text dark:text-text-dark"
            >
                <Bot
                    className="w-4 h-4 shrink-0 text-text-muted dark:text-text-muted-dark"
                    aria-hidden
                />
                {t('title')}
            </h3>
            <p className="text-sm text-text-muted dark:text-text-muted-dark">{t('description')}</p>
            <p className="text-sm text-text-muted dark:text-text-muted-dark">{t('permissions')}</p>
            <div className="text-xs text-text-muted dark:text-text-muted-dark">
                <span className="block mb-1">{t('addressLabel')}</span>
                <code
                    dir="ltr"
                    className={`${CODE_CLASS} inline-block max-w-full px-2 py-1 break-all`}
                >
                    {serverUrl}
                </code>
            </div>
            <AssistantConfig serverUrl={serverUrl} />
            <div className="text-xs text-text-muted dark:text-text-muted-dark empty:hidden">
                <EverHostLink href={ASSISTANT_GUIDE_URL}>{t('guide')}</EverHostLink>
            </div>
        </section>
    );
}
