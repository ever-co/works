import 'server-only';

import { getTranslations } from 'next-intl/server';
import { ApiResponseError } from '@/lib/api/server-api';

/** The provider categories of a refusal the page has a name for. */
const NAMED_PROVIDERS = ['pipeline', 'ai', 'search', 'contentExtractor', 'screenshot'] as const;

function isProviderErrors(value: unknown): value is Record<string, unknown> {
    if (!value) return false;
    if (typeof value !== 'object') return false;
    return !Array.isArray(value);
}

/**
 * The text of a provider refusal: the API's `{ message, providerErrors }` envelope, sent when a
 * generation starts with a provider that is not set up. It names each missing provider on its
 * own line, so a person sees what to set up rather than only "One or more selected providers
 * are not available." Undefined for any other error.
 */
export async function providerRefusalText(error: unknown): Promise<string | undefined> {
    if (!(error instanceof ApiResponseError)) {
        return undefined;
    }
    const providerErrors = error.details?.providerErrors;
    if (!isProviderErrors(providerErrors)) {
        return undefined;
    }
    const t = await getTranslations('onboarding.setup.console');
    const providerName = (category: string) => {
        const named = NAMED_PROVIDERS.find((name) => name === category);
        if (named === undefined) {
            return category;
        }
        return t(`providers.${named}`);
    };
    const lines = Object.entries(providerErrors)
        .filter(([, message]) => typeof message === 'string' && message.length > 0)
        .map(([category, message]) =>
            t('providers.line', { provider: providerName(category), message: message as string }),
        );
    return [error.message, ...lines].filter(Boolean).join('\n');
}
