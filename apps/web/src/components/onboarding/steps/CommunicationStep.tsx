'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { AlertCircle, ArrowRight, Check, ChevronDown, ExternalLink, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';
import {
    checkPluginConnection,
    enablePlugin,
    type PluginConnectionCheck,
} from '@/app/actions/plugins';
import { OnboardingPluginStep } from '../OnboardingPluginStep';
import { DiscordChannelCard } from './DiscordChannelCard';
import type { UserPlugin } from '@/lib/api/plugins';
import type { OAuthConnectionInfo } from '@/lib/api/plugins-capabilities/oauth';
import type { GitProviderConnectionInfo } from '@/lib/api/plugins-capabilities/git-providers';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';

const ICON_CLASS = 'h-5 w-5';

/** Plugin id backing the Slack card. Mirrors the ids the wizard already
 *  hard-codes for the GitHub / Postgres steps. */
export const SLACK_CONNECTOR_PLUGIN_ID = 'slack-connector';

/** Monochrome Slack mark (four lozenges), rendered at currentColor. */
function SlackMark() {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            className={ICON_CLASS}
            aria-hidden="true"
            fill="currentColor"
        >
            <path d="M5.1 15.2a2.1 2.1 0 1 1-2.1-2.1h2.1v2.1zm1 0a2.1 2.1 0 0 1 4.2 0v5.2a2.1 2.1 0 1 1-4.2 0v-5.2zM8.2 5a2.1 2.1 0 1 1 2.1-2.1V5H8.2zm0 1.1a2.1 2.1 0 0 1 0 4.2H3a2.1 2.1 0 1 1 0-4.2h5.2zM18.9 8.8a2.1 2.1 0 1 1 2.1 2.1h-2.1V8.8zm-1 0a2.1 2.1 0 0 1-4.2 0V3.6a2.1 2.1 0 1 1 4.2 0v5.2zM15.8 19a2.1 2.1 0 1 1-2.1 2.1V19h2.1zm0-1.1a2.1 2.1 0 0 1 0-4.2H21a2.1 2.1 0 1 1 0 4.2h-5.2z" />
        </svg>
    );
}

export interface CommunicationStepProps {
    /**
     * The `slack-connector` plugin as returned by `GET /api/plugins`, when
     * it is installed in this environment. Present ⇒ the card connects in
     * place; absent ⇒ the card falls back to the Settings → Plugins link
     * (self-hosted images that ship without the connector).
     */
    readonly slackPlugin?: UserPlugin | null;
    readonly slackConnection?: OAuthConnectionInfo | GitProviderConnectionInfo | null;
    readonly isStatusLoading?: boolean;
    /** Fired after a successful enable so the wizard can refresh statuses. */
    readonly onConnected?: (pluginId: string) => void;
    /** The `discord-channel` plugin: see `discordPluginOf` for `null` and `undefined`. */
    readonly discordPlugin?: UserPlugin | null;
}

/**
 * "Communication" step (Wave 6, feature b) — connect the chat
 * workspaces the org lives in.
 *
 * Audit item (b): the Slack card used to be a link OUT to
 * `/plugins/slack-connector`, which dropped the user out of the wizard
 * mid-flow. It now connects IN PLACE: expanding the card renders the
 * connector's own settings panel (`OnboardingPluginStep` — the exact
 * component every other config step uses, so the bot token / signing
 * secret / default channel fields and their save+validate round-trip are
 * unchanged) plus an Enable action wired to the existing
 * `enablePlugin` server action.
 *
 * The link to the full plugin settings page is kept as a secondary
 * affordance — additive, not a replacement.
 *
 * Discord connects in place too, as a notification channel: see
 * `DiscordChannelCard`. The step is always skippable via the wizard footer.
 */
export function CommunicationStep({
    slackPlugin,
    slackConnection,
    isStatusLoading,
    onConnected,
    discordPlugin,
}: CommunicationStepProps = {}) {
    const t = useTranslations('onboarding.communicationStep');
    const [expanded, setExpanded] = useState(false);
    const [saves, setSaves] = useState(0);
    const countSave = useCallback(() => setSaves((count) => count + 1), []);
    const canConnectInPlace = Boolean(slackPlugin);

    return (
        <div className="space-y-5 max-w-3xl">
            <header>
                <h3 className="text-lg font-semibold text-text dark:text-text-dark">
                    {t('title')}
                </h3>
                <p className="mt-1 text-sm text-text-muted dark:text-text-muted-dark">
                    {t('description')}
                </p>
            </header>

            <div className="space-y-2">
                <div
                    className={cn(
                        'rounded-lg border bg-surface dark:bg-surface-dark transition-all',
                        expanded
                            ? 'border-primary/40 shadow-sm'
                            : 'border-border dark:border-border-dark hover:border-border-secondary dark:hover:border-white/15',
                    )}
                >
                    <div className="flex items-start gap-3 p-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-secondary dark:bg-white/5 text-text dark:text-text-dark">
                            <SlackMark />
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-sm font-semibold text-text dark:text-text-dark truncate">
                                    {t('slack.name')}
                                </p>
                                {canConnectInPlace ? (
                                    <Button
                                        size="sm"
                                        variant={expanded ? 'ghost' : 'secondary'}
                                        aria-expanded={expanded}
                                        data-testid="onboarding-communication-connect-slack"
                                        onClick={() => setExpanded((open) => !open)}
                                    >
                                        {expanded ? t('slack.close') : t('slack.action')}
                                        <ChevronDown
                                            className={cn(
                                                'ms-1.5 h-3.5 w-3.5 transition-transform',
                                                expanded && 'rotate-180',
                                            )}
                                        />
                                    </Button>
                                ) : (
                                    <Button size="sm" variant="secondary" asChild>
                                        <Link
                                            href={`${ROUTES.DASHBOARD_PLUGINS}/${SLACK_CONNECTOR_PLUGIN_ID}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            data-testid="onboarding-communication-connect-slack"
                                        >
                                            {t('slack.action')}{' '}
                                            <span className="sr-only">
                                                {t('slack.opensInNewTab')}
                                            </span>
                                            <ArrowRight className="ms-1.5 h-3.5 w-3.5 rtl:rotate-180" />
                                        </Link>
                                    </Button>
                                )}
                            </div>
                            <p className="mt-1 text-xs text-text-muted dark:text-text-muted-dark leading-relaxed">
                                {t('slack.description')}
                            </p>
                        </div>
                    </div>

                    {expanded && slackPlugin ? (
                        <div
                            className="border-t border-border dark:border-border-dark px-4 py-3 space-y-4"
                            data-testid="onboarding-communication-slack-panel"
                        >
                            <OnboardingPluginStep
                                plugin={slackPlugin}
                                connection={slackConnection}
                                isStatusLoading={isStatusLoading}
                                onSaved={countSave}
                            />
                            <SlackEnableRow
                                plugin={slackPlugin}
                                saves={saves}
                                onConnected={onConnected}
                            />
                        </div>
                    ) : null}
                </div>

                <DiscordChannelCard plugin={discordPlugin} />
            </div>

            <p className="text-xs text-text-muted dark:text-text-muted-dark">{t('skipHint')}</p>
        </div>
    );
}

// ─── In-place enable ────────────────────────────────────────────────────────

/**
 * Enable row for the expanded Slack card. Saving credentials
 * (`OnboardingPluginStep`) and enabling the plugin are two distinct
 * server operations in this codebase, so both are offered here rather
 * than being conflated: the user pastes the bot token, saves, then flips
 * the connector on without leaving the wizard. "Connected" is only said
 * once Slack itself has accepted the token.
 *
 * The Settings → Plugins link is kept as a secondary escape hatch for
 * everything the compact panel doesn't cover (per-Work overrides,
 * disable, advanced fields).
 */
function SlackEnableRow({
    plugin,
    saves,
    onConnected,
}: {
    readonly plugin: UserPlugin;
    /** How often the settings were stored since the card was opened. */
    readonly saves: number;
    readonly onConnected?: (pluginId: string) => void;
}) {
    const t = useTranslations('onboarding.communicationStep');
    const answerOf = useAnswerOf();
    const [enabled, setEnabled] = useState(Boolean(plugin.enabled));
    const [isEnabling, setIsEnabling] = useState(false);

    const handleEnable = useCallback(async () => {
        setIsEnabling(true);
        try {
            const result = await answerOf(enablePlugin(plugin.pluginId), { canRepeat: true });
            if (result.success) {
                setEnabled(true);
                toast.success(t('slack.enabledToast'));
                onConnected?.(plugin.pluginId);
            } else {
                toast.error(result.error ?? t('slack.enableFailed'));
            }
        } finally {
            setIsEnabling(false);
        }
    }, [answerOf, onConnected, plugin.pluginId, t]);

    return (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border dark:border-border-dark pt-3">
            {enabled ? (
                <SlackConnection pluginId={plugin.pluginId} saves={saves} />
            ) : (
                <Button
                    size="sm"
                    loading={isEnabling}
                    data-testid="onboarding-communication-slack-enable"
                    onClick={() => void handleEnable()}
                >
                    {t('slack.enable')}
                </Button>
            )}

            <Link
                href={`${ROUTES.DASHBOARD_PLUGINS}/${plugin.pluginId}`}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="onboarding-communication-slack-settings-link"
                className="inline-flex items-center gap-1 text-xs text-text-muted dark:text-text-muted-dark underline hover:text-primary"
            >
                {t('slack.advancedSettings')} {t('slack.opensInNewTab')}
                <ExternalLink className="h-3 w-3" />
            </Link>
        </div>
    );
}

/** What stands beside "Switched on" when Slack is not connected, by the code of the check. */
const WHAT_IS_MISSING: Partial<Record<string, 'tokenMissing' | 'tokenRefused'>> = {
    token_missing: 'tokenMissing',
    token_refused: 'tokenRefused',
};

/** Says whether Slack accepts the token. Asked when the card is opened and after each save. */
function SlackConnection({
    pluginId,
    saves,
}: {
    readonly pluginId: string;
    readonly saves: number;
}) {
    const t = useTranslations('onboarding.communicationStep.slack');
    const [answer, setAnswer] = useState<{ saves: number; check: PluginConnectionCheck }>();

    useEffect(() => {
        let isCurrent = true;
        const ask = async () => {
            const check = await checkPluginConnection(pluginId).catch(
                (): PluginConnectionCheck => ({ isConnected: false }),
            );
            if (isCurrent) setAnswer({ saves, check });
        };
        void ask();
        return () => {
            isCurrent = false;
        };
    }, [pluginId, saves]);

    if (answer?.saves !== saves) {
        return (
            <SlackState icon={<Loader2 className="h-4 w-4 shrink-0 animate-spin" />}>
                {t('enabled')} {t('checking')}
            </SlackState>
        );
    }

    const { check } = answer;
    // An older connector cannot check and says so with a success that names no workspace.
    const workspace = check.isConnected ? check.details?.team : undefined;
    if (typeof workspace === 'string') {
        return (
            <SlackState icon={<Check className="h-4 w-4 shrink-0" />} className="text-success">
                {t('connectedTo', { workspace })}
            </SlackState>
        );
    }

    const code = check.isConnected ? undefined : check.code;
    const missing = WHAT_IS_MISSING[code ?? ''] ?? 'notChecked';
    return (
        <SlackState
            icon={<AlertCircle className="h-4 w-4 shrink-0 text-warning" />}
            className="text-text-secondary dark:text-text-secondary-dark"
        >
            {t('enabled')} {t(missing)}
        </SlackState>
    );
}

function SlackState({
    icon,
    className,
    children,
}: {
    readonly icon: ReactNode;
    readonly className?: string;
    readonly children: ReactNode;
}) {
    return (
        <span
            role="status"
            className={cn('inline-flex min-w-0 items-center gap-1.5 text-sm', className)}
            data-testid="onboarding-communication-slack-enabled"
        >
            {icon}
            <span className="min-w-0 wrap-anywhere">{children}</span>
        </span>
    );
}
