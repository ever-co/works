/** Texts under `notifications-v2.channels.fields`. */
type FieldLabelKey =
    | 'webhookUrl'
    | 'incomingWebhookUrl'
    | 'botToken'
    | 'chatId'
    | 'accessToken'
    | 'phoneNumberId'
    | 'recipient'
    | 'apiKey'
    | 'workflowId'
    | 'subscriberId';

export interface ProviderField {
    key: string;
    labelKey: FieldLabelKey;
    type: 'text' | 'url' | 'password';
    /** An example that reads the same in every language. */
    placeholder?: string;
    placeholderKey?: 'chatIdPlaceholder';
}

export interface ProviderDef {
    id: string;
    label: string;
    fields: ProviderField[];
}

/**
 * Add-channel wizard provider catalog. Each provider's `fields` map to the
 * `targetConfig` keys the matching channel plugin validates (see
 * `packages/plugins/<provider>-channel`).
 */
export const PROVIDERS: ProviderDef[] = [
    {
        id: 'discord-channel',
        label: 'Discord',
        fields: [
            {
                key: 'webhookUrl',
                labelKey: 'webhookUrl',
                type: 'url',
                placeholder: 'https://discord.com/api/webhooks/…',
            },
        ],
    },
    {
        id: 'slack-channel',
        label: 'Slack',
        fields: [
            {
                key: 'webhookUrl',
                labelKey: 'incomingWebhookUrl',
                type: 'url',
                placeholder: 'https://hooks.slack.com/services/…',
            },
        ],
    },
    {
        id: 'telegram-channel',
        label: 'Telegram',
        fields: [
            {
                key: 'botToken',
                labelKey: 'botToken',
                type: 'password',
                placeholder: '123456:ABC-DEF…',
            },
            {
                key: 'chatId',
                labelKey: 'chatId',
                type: 'text',
                placeholderKey: 'chatIdPlaceholder',
            },
        ],
    },
    {
        id: 'whatsapp-channel',
        label: 'WhatsApp',
        fields: [
            { key: 'accessToken', labelKey: 'accessToken', type: 'password' },
            { key: 'phoneNumberId', labelKey: 'phoneNumberId', type: 'text' },
            { key: 'to', labelKey: 'recipient', type: 'text', placeholder: '+15551234567' },
        ],
    },
    {
        id: 'novu-channel',
        label: 'Novu',
        fields: [
            { key: 'apiKey', labelKey: 'apiKey', type: 'password' },
            { key: 'workflowId', labelKey: 'workflowId', type: 'text' },
            { key: 'subscriberId', labelKey: 'subscriberId', type: 'text' },
        ],
    },
];

export function findProvider(pluginId: string): ProviderDef | undefined {
    return PROVIDERS.find((provider) => provider.id === pluginId);
}

export function providerLabel(pluginId: string): string {
    return findProvider(pluginId)?.label ?? pluginId;
}
