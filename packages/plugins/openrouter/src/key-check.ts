import type { AiCredentialCheckResult } from '@ever-works/plugin';

const CHECK_TIMEOUT_MS = 15_000;
const UNAUTHORIZED = 401;

/**
 * Asks OpenRouter who a key belongs to: it costs nothing, unlike a test answer,
 * and says when the key ends (https://openrouter.ai/docs/api/api-reference/api-keys/get-current-key).
 *
 * Only 401 means "this key is refused". Anything else that goes wrong says
 * nothing about the key, so it is not held against it.
 */
export async function checkOpenRouterKey(baseUrl: string, apiKey: string): Promise<AiCredentialCheckResult> {
	const response = await fetch(`${baseUrl}/key`, {
		headers: { Authorization: `Bearer ${apiKey}` },
		signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
	});
	if (response.status === UNAUTHORIZED) return { ok: false, rejected: true };
	if (!response.ok) return { ok: false, rejected: false };

	const answer = (await response.json()) as { data?: { expires_at?: unknown } };
	const expiresAt = toDate(answer.data?.expires_at);
	if (!expiresAt) return { ok: true };
	return { ok: true, expiresAt };
}

function toDate(value: unknown): Date | null {
	if (typeof value !== 'string') return null;
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return null;
	return date;
}
