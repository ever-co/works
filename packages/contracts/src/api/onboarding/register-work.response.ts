import type { OnboardingStatus } from './onboarding-status.js';

export type RegisterWorkStatus = OnboardingStatus;

export interface RegisterWorkResponse {
	onboardingId: string;
	workId: string;
	status: RegisterWorkStatus;
	statusUrl: string;
	subdomain: string;
	deploymentUrl?: string;
	warnings?: ReadonlyArray<string>;
	/**
	 * Signs every webhook sent to the registration's `webhookUrl`. Returned once, in the
	 * response that created the registration, and only when a `webhookUrl` was given.
	 */
	webhookSecret?: string;
}

export type RegisterWorkErrorCode =
	| 'validation_error'
	| 'gh_repo_access_denied'
	| 'gh_credential_invalid'
	| 'gh_insufficient_scope_for_repo_creation'
	| 'manifest_missing'
	| 'manifest_invalid'
	| 'unsupported_capability'
	| 'repo_already_owned'
	| 'subdomain_taken'
	| 'rate_limited'
	| 'internal_error';

export interface ManifestValidationError {
	path: string;
	message: string;
	subcode?: string;
}

export interface RegisterWorkErrorBody {
	statusCode: number;
	code: RegisterWorkErrorCode;
	message: string;
	errors?: ReadonlyArray<ManifestValidationError>;
}
