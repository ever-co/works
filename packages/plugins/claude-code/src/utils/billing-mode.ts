import type { SettingChoice } from '@ever-works/plugin';
import type { ClaudeAuthMode } from './subprocess-env.js';

/**
 * What people read for each Billing Mode. The stored values stay
 * `subscription` and `api-key`: saved settings, the API and the CLI use them.
 */
export const BILLING_MODE_LABEL: Readonly<Record<ClaudeAuthMode, string>> = {
	subscription: 'Claude subscription',
	'api-key': 'Anthropic API key'
};

export const BILLING_MODE_CHOICES: readonly SettingChoice<ClaudeAuthMode>[] = [
	{ value: 'subscription', label: BILLING_MODE_LABEL.subscription },
	{ value: 'api-key', label: BILLING_MODE_LABEL['api-key'] }
];
