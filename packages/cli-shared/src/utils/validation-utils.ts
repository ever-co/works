export const GIT_USERNAME_REGEX =
	/^(?:[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}|[a-zA-Z0-9]+(-[a-zA-Z0-9]+)*(_[a-zA-Z0-9]+))$/i;

/**
 * Validates URL format
 */
export function validateUrl(url: string): { isValid: boolean; error?: string } {
	try {
		const parsed = new URL(url);
		// Security: restrict to http(s) so non-fetchable/dangerous schemes
		// (file:, javascript:, data:, ftp:, etc.) cannot pass validation and
		// be stored as work config or handed to downstream fetch/agent code (SSRF/LFI).
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
			return { isValid: false, error: 'Only http and https URLs are allowed (e.g., https://example.com)' };
		}
		return { isValid: true };
	} catch {
		return { isValid: false, error: 'Please enter a valid URL (e.g., https://example.com)' };
	}
}

/**
 * Validates email format: a local part, `@`, then dot-separated labels (at
 * least two). The domain's labels exclude `.`, so no two runs can trade
 * characters and the check is linear (CodeQL js/polynomial-redos); it also
 * refuses an empty label (`a@b..c`, `a@b.c.`).
 */
export function validateEmail(email: string): { isValid: boolean; error?: string } {
	const emailRegex = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
	if (!emailRegex.test(email)) {
		return { isValid: false, error: 'Please enter a valid email address' };
	}
	return { isValid: true };
}

/**
 * Validates git username format
 */
export function validateGitUsername(username: string): { isValid: boolean; error?: string } {
	if (username.length < 1 || username.length > 39) {
		return { isValid: false, error: 'Username must be between 1 and 39 characters' };
	}

	if (!GIT_USERNAME_REGEX.test(username)) {
		return {
			isValid: false,
			error: 'Username can only contain alphanumeric characters and hyphens, and cannot start or end with a hyphen'
		};
	}

	return { isValid: true };
}

/**
 * Validates API key format (basic validation)
 */
export function validateApiKey(apiKey: string): { isValid: boolean; error?: string } {
	if (apiKey.length < 10) {
		return { isValid: false, error: 'API key seems too short (minimum 10 characters)' };
	}
	if (apiKey.length > 200) {
		return { isValid: false, error: 'API key seems too long (maximum 200 characters)' };
	}
	return { isValid: true };
}

/**
 * Validates model name format
 */
export function validateModelName(modelName: string): { isValid: boolean; error?: string } {
	if (modelName.length < 2) {
		return { isValid: false, error: 'Model name must be at least 2 characters long' };
	}
	if (modelName.length > 100) {
		return { isValid: false, error: 'Model name must be less than 100 characters' };
	}
	// Allow alphanumeric, hyphens, underscores, dots, and slashes (for provider/model format)
	const modelRegex = /^[a-zA-Z0-9\-_.\/]+$/;
	if (!modelRegex.test(modelName)) {
		return {
			isValid: false,
			error: 'Model name can only contain letters, numbers, hyphens, underscores, dots, and slashes (e.g., gpt-4, claude-3-opus, provider/model-name)'
		};
	}
	return { isValid: true };
}

/** Validates the display name of a Work. */
export function validateWorkName(name: string): string | true {
	if (name.length < 2) {
		return 'Work name must be at least 2 characters long';
	}
	if (name.length > 100) {
		return 'Work name must be less than 100 characters';
	}
	return true;
}

/** Validates the description of a Work. */
export function validateWorkDescription(description: string): string | true {
	if (description.length < 10) {
		return 'Description must be at least 10 characters long';
	}
	if (description.length > 500) {
		return 'Description must be less than 500 characters';
	}
	return true;
}

/** Validates what a generation is asked to make. The upper bound is the one of the API. */
export function validateGenerationPrompt(prompt: string): string | true {
	if (prompt.length < 10) {
		return 'Prompt must be at least 10 characters long';
	}
	if (prompt.length > 5000) {
		return 'Prompt must be at most 5000 characters long';
	}
	return true;
}

/** Validates a number as a person writes it, with the bounds a form gives. */
export function validateNumberText(input: string, min?: number, max?: number): string | true {
	const value = parseFloat(input);
	if (isNaN(value)) {
		return 'Please enter a valid number (decimals allowed, e.g., 0.7)';
	}
	if (min !== undefined && value < min) {
		return `Value must be at least ${min}`;
	}
	if (max !== undefined && value > max) {
		return `Value must be at most ${max}`;
	}
	return true;
}
