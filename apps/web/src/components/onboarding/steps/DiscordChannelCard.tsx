'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Check, ChevronDown, ExternalLink, Loader2 } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ROUTES } from '@/lib/constants';
import { cn } from '@/lib/utils/cn';
import {
    createNotificationChannel,
    deleteNotificationChannel,
    listNotificationChannelNames,
    sendNotificationChannelTest,
} from '@/app/actions/notification-channels';
import type { UserPlugin } from '@/lib/api/plugins';
import { PluginLoadFailure } from '@/components/plugins/PluginLoadFailure';
import { DISCORD_CHANNEL_PLUGIN_ID, isDiscordWebhookUrl } from './discord-webhook';

const CHANNEL_NAME = 'Discord';

type ConnectFailure = 'invalidUrl' | 'saveFailed' | 'testFailed' | 'notRemoved';

/** A request that got no answer counts as a "no": the caller has to know, not to crash. */
async function hasSucceeded(request: Promise<{ success: boolean }>): Promise<boolean> {
    try {
        const { success } = await request;
        return success;
    } catch {
        return false;
    }
}

/**
 * Saves the channel and sends one message through it. A channel that Discord
 * refuses is removed again, so a corrected address does not leave a dead one behind.
 */
async function connectChannel(webhookUrl: string): Promise<ConnectFailure | null> {
    if (!isDiscordWebhookUrl(webhookUrl)) {
        return 'invalidUrl';
    }
    const created = await createNotificationChannel({
        pluginId: DISCORD_CHANNEL_PLUGIN_ID,
        name: CHANNEL_NAME,
        targetConfig: { webhookUrl },
    });
    if (!created.success || !created.channel) {
        return 'saveFailed';
    }
    const channelId = created.channel.id;
    const isDelivered = await hasSucceeded(sendNotificationChannelTest(channelId));
    if (isDelivered) {
        return null;
    }
    const isRemoved = await hasSucceeded(deleteNotificationChannel(channelId));
    if (isRemoved) {
        return 'testFailed';
    }
    return 'notRemoved';
}

/** Monochrome Discord mark, rendered at currentColor. */
function DiscordMark() {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            className="h-5 w-5"
            aria-hidden="true"
            fill="currentColor"
        >
            <path d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.44.87-.6 1.25a18.3 18.3 0 0 0-5.49 0 12.6 12.6 0 0 0-.61-1.25.08.08 0 0 0-.08-.04 19.7 19.7 0 0 0-4.88 1.52.07.07 0 0 0-.04.03C.53 9.05-.32 13.58.1 18.06c0 .02.01.04.03.05a19.9 19.9 0 0 0 6 3.03.08.08 0 0 0 .08-.02c.46-.63.87-1.3 1.22-2a.08.08 0 0 0-.04-.1 13 13 0 0 1-1.87-.9.08.08 0 0 1-.01-.12c.13-.1.25-.19.37-.29a.07.07 0 0 1 .08-.01c3.93 1.8 8.18 1.8 12.06 0a.07.07 0 0 1 .08 0c.12.11.25.2.37.3a.08.08 0 0 1 0 .12c-.6.35-1.22.64-1.88.9a.08.08 0 0 0-.04.1c.36.7.78 1.37 1.22 2a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6.02-3.04.08.08 0 0 0 .03-.05c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.15-1.08-2.15-2.42 0-1.33.95-2.42 2.15-2.42 1.22 0 2.18 1.1 2.16 2.42 0 1.34-.94 2.42-2.16 2.42z" />
        </svg>
    );
}

function SettingsLink({ href, label }: { readonly href: string; readonly label: string }) {
    return (
        <Link
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-text-muted dark:text-text-muted-dark underline hover:text-primary"
        >
            {label}
            <ExternalLink className="h-3 w-3" />
        </Link>
    );
}

interface DiscordChannelCardProps {
    /** The `discord-channel` plugin: see `discordPluginOf` for `null` and `undefined`. */
    readonly plugin?: UserPlugin | null;
}

/**
 * The Discord card of the Communication step.
 *
 * It connects the notification channel (`discord-channel`): that is what posts
 * notifications and the messages of an Agent. The `discord-connector` plugin also
 * exists, but nothing in the platform sends through it yet.
 */
export function DiscordChannelCard({ plugin }: DiscordChannelCardProps) {
    const t = useTranslations('onboarding.communicationStep.discord');
    const [expanded, setExpanded] = useState(false);
    const [webhookUrl, setWebhookUrl] = useState('');
    const isUnknown = plugin === undefined;
    const isMissing = plugin === null;
    const hasFailedToLoad = plugin?.state === 'error';
    const isUsable = Boolean(plugin) && !hasFailedToLoad;
    const toggleKey = expanded ? 'close' : 'action';

    return (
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
                    <DiscordMark />
                </div>
                <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-text dark:text-text-dark truncate">
                            {t('name')}
                        </p>
                        {isUsable && (
                            <Button
                                size="sm"
                                variant={expanded ? 'ghost' : 'secondary'}
                                aria-expanded={expanded}
                                data-testid="onboarding-communication-connect-discord"
                                onClick={() => setExpanded((open) => !open)}
                            >
                                {t(toggleKey)}
                                <ChevronDown
                                    className={cn(
                                        'ms-1.5 h-3.5 w-3.5 transition-transform',
                                        expanded && 'rotate-180',
                                    )}
                                />
                            </Button>
                        )}
                    </div>
                    <p className="mt-1 text-xs text-text-muted dark:text-text-muted-dark leading-relaxed">
                        {t('description')}
                    </p>
                    {hasFailedToLoad && (
                        <div className="mt-2">
                            <PluginLoadFailure />
                        </div>
                    )}
                    {isUnknown && (
                        <p
                            role="status"
                            className="mt-2 text-xs text-text-muted dark:text-text-muted-dark"
                            data-testid="onboarding-communication-discord-not-checked"
                        >
                            {t('notChecked')}
                        </p>
                    )}
                    {isMissing && (
                        <p
                            className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-muted dark:text-text-muted-dark"
                            data-testid="onboarding-communication-discord-missing"
                        >
                            {t('notInstalled')}
                            <SettingsLink href={ROUTES.DASHBOARD_PLUGINS} label={t('allPlugins')} />
                        </p>
                    )}
                </div>
            </div>

            {expanded && isUsable && (
                <div
                    className="border-t border-border dark:border-border-dark px-4 py-3 space-y-4"
                    data-testid="onboarding-communication-discord-panel"
                >
                    <DiscordChannelPanel
                        webhookUrl={webhookUrl}
                        onWebhookUrlChange={setWebhookUrl}
                    />
                    <div className="border-t border-border dark:border-border-dark pt-3">
                        <SettingsLink
                            href={ROUTES.DASHBOARD_SETTINGS_CHANNELS}
                            label={t('allChannels')}
                        />
                    </div>
                </div>
            )}
        </div>
    );
}

interface DiscordChannelPanelProps {
    readonly webhookUrl: string;
    readonly onWebhookUrlChange: (webhookUrl: string) => void;
}

function DiscordChannelPanel({ webhookUrl, onWebhookUrlChange }: DiscordChannelPanelProps) {
    const t = useTranslations('onboarding.communicationStep.discord');
    const [isLoading, setIsLoading] = useState(true);
    const [existingNames, setExistingNames] = useState<readonly string[]>([]);
    const [isConnectedNow, setIsConnectedNow] = useState(false);

    useEffect(() => {
        let isShown = true;
        // A list that cannot be read leaves the form: connecting must stay possible.
        void listNotificationChannelNames(DISCORD_CHANNEL_PLUGIN_ID)
            .catch((): string[] => [])
            .then((names) => {
                if (isShown) {
                    setExistingNames(names);
                    setIsLoading(false);
                }
            });
        return () => {
            isShown = false;
        };
    }, []);

    if (isLoading) {
        return (
            <p
                role="status"
                className="flex items-center gap-2 text-sm text-text-muted dark:text-text-muted-dark"
            >
                <Loader2 className="h-4 w-4 animate-spin" />
                {t('loading')}
            </p>
        );
    }
    if (isConnectedNow) {
        return <DiscordConnected message={t('connected')} />;
    }
    if (existingNames.length > 0) {
        return (
            <DiscordConnected
                message={t('alreadyConnected', { names: existingNames.join(', ') })}
            />
        );
    }
    return (
        <DiscordWebhookForm
            webhookUrl={webhookUrl}
            onWebhookUrlChange={onWebhookUrlChange}
            onConnected={() => {
                onWebhookUrlChange('');
                setIsConnectedNow(true);
            }}
        />
    );
}

function DiscordConnected({ message }: { readonly message: string }) {
    const t = useTranslations('onboarding.communicationStep.discord');

    return (
        <div className="space-y-2" data-testid="onboarding-communication-discord-connected">
            <p role="status" className="flex items-start gap-1.5 text-sm text-success">
                <Check className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words">{message}</span>
            </p>
            <p className="text-xs text-text-muted dark:text-text-muted-dark leading-relaxed">
                {t('nextStep')}
            </p>
            <SettingsLink
                href={ROUTES.DASHBOARD_SETTINGS_NOTIFICATIONS}
                label={t('chooseNotifications')}
            />
        </div>
    );
}

interface DiscordWebhookFormProps extends DiscordChannelPanelProps {
    readonly onConnected: () => void;
}

function DiscordWebhookForm({
    webhookUrl,
    onWebhookUrlChange,
    onConnected,
}: DiscordWebhookFormProps) {
    const t = useTranslations('onboarding.communicationStep.discord');
    const tFields = useTranslations('notifications-v2.channels.fields');
    const [failure, setFailure] = useState<ConnectFailure | null>(null);
    const [isConnecting, setIsConnecting] = useState(false);
    const address = webhookUrl.trim();
    const failureText = failure ? t(failure, { link: t('allChannels') }) : undefined;

    const connect = async () => {
        setFailure(null);
        setIsConnecting(true);
        try {
            const result = await connectChannel(address);
            if (result === null) {
                onConnected();
                return;
            }
            setFailure(result);
        } catch {
            setFailure('saveFailed');
        } finally {
            setIsConnecting(false);
        }
    };

    const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void connect();
    };

    return (
        <form className="space-y-3" onSubmit={handleSubmit}>
            <Input
                label={tFields('webhookUrl')}
                helperText={t('webhookHelp')}
                error={failureText}
                value={webhookUrl}
                onChange={(event) => onWebhookUrlChange(event.target.value)}
                placeholder="https://discord.com/api/webhooks/…"
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                disabled={isConnecting}
                data-testid="onboarding-communication-discord-webhook"
            />
            <Button
                type="submit"
                size="sm"
                loading={isConnecting}
                disabled={address === ''}
                data-testid="onboarding-communication-discord-connect"
            >
                {t('connect')}
            </Button>
        </form>
    );
}
