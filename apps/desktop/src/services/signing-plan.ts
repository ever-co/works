/**
 * Code-signing resolution for packaged desktop builds.
 *
 * Signing material never lives in the repository: CI injects it from
 * repository secrets. This module turns whatever is present in the environment
 * into an explicit plan — which env vars electron-builder should see, which
 * config overrides to pass, and (crucially) a LOUD warning when a build
 * degrades to unsigned so nobody ships an unsigned installer by accident.
 *
 * Forks and pull requests from forks never receive secrets, so the unsigned
 * path is a first-class, supported outcome rather than a failure.
 *
 * Values are never logged — only the NAMES of the variables involved.
 */

export type SigningTargetOs = 'win' | 'mac' | 'linux';

/** Repository secrets, mapped to env var names by the packaging workflow. */
export const SIGNING_ENV_VARS = {
	// Windows, preferred: Azure Trusted Signing (Azure Artifact Signing). The three
	// credentials are an Entra ID service principal with the Certificate Profile
	// Signer role; the TrustedSigning PowerShell module electron-builder runs reads
	// them from the environment. The other four name the account, its endpoint,
	// the certificate profile and the certificate's subject CN, and are not secret.
	azureTenantId: 'AZURE_TENANT_ID',
	azureClientId: 'AZURE_CLIENT_ID',
	azureClientSecret: 'AZURE_CLIENT_SECRET',
	azureEndpoint: 'DESKTOP_WINDOWS_AZURE_ENDPOINT',
	azureAccount: 'DESKTOP_WINDOWS_AZURE_ACCOUNT',
	azureProfile: 'DESKTOP_WINDOWS_AZURE_PROFILE',
	windowsPublisherName: 'DESKTOP_WINDOWS_PUBLISHER_NAME',
	// Windows, fallback: a PFX certificate.
	windowsCertificate: 'DESKTOP_WINDOWS_CERTIFICATE_BASE64',
	windowsCertificatePassword: 'DESKTOP_WINDOWS_CERTIFICATE_PASSWORD',
	macCertificate: 'DESKTOP_MACOS_CERTIFICATE_BASE64',
	macCertificatePassword: 'DESKTOP_MACOS_CERTIFICATE_PASSWORD',
	appleId: 'DESKTOP_APPLE_ID',
	appleAppSpecificPassword: 'DESKTOP_APPLE_APP_SPECIFIC_PASSWORD',
	appleTeamId: 'DESKTOP_APPLE_TEAM_ID'
} as const;

export interface SigningPlan {
	os: SigningTargetOs;
	/** True when electron-builder will actually sign the artifacts. */
	signed: boolean;
	/** How the artifacts are signed: Azure Trusted Signing, a certificate file, or not at all. */
	method: 'azure' | 'certificate' | 'none';
	/** True when macOS notarization credentials are also present. */
	notarize: boolean;
	/** False for platforms where signing does not apply (Linux). */
	supported: boolean;
	/** Env vars to hand electron-builder (values copied from the source env). */
	env: Record<string, string>;
	/** Extra `-c.<path>=<value>` CLI arguments. */
	configArgs: string[];
	/** Names of the missing secrets that caused a degrade (never values). */
	missing: string[];
	/** Loud, human-readable line to print when the build degrades to unsigned. */
	warning?: string;
}

type EnvLike = Record<string, string | undefined>;

function present(env: EnvLike, name: string): boolean {
	const value = env[name];
	return typeof value === 'string' && value.trim() !== '';
}

function missingOf(env: EnvLike, names: string[]): string[] {
	return names.filter((name) => !present(env, name));
}

function unsignedWarning(os: SigningTargetOs, missing: string[]): string {
	return [
		`UNSIGNED BUILD (${os}): code-signing secrets are not available, so the installer will NOT be signed.`,
		`Missing repository secrets: ${missing.join(', ')}.`,
		'Users will see an OS publisher warning. This is expected for forks and pull requests;',
		'release builds must run with the signing secrets configured.'
	].join(' ');
}

const AZURE_CREDENTIALS = [
	SIGNING_ENV_VARS.azureTenantId,
	SIGNING_ENV_VARS.azureClientId,
	SIGNING_ENV_VARS.azureClientSecret
];

const AZURE_SETTINGS = [
	SIGNING_ENV_VARS.azureEndpoint,
	SIGNING_ENV_VARS.azureAccount,
	SIGNING_ENV_VARS.azureProfile,
	SIGNING_ENV_VARS.windowsPublisherName
];

const WINDOWS_CERTIFICATE = [SIGNING_ENV_VARS.windowsCertificate, SIGNING_ENV_VARS.windowsCertificatePassword];

function unsignedWindowsPlan(missing: string[], warning: string): SigningPlan {
	return {
		os: 'win',
		signed: false,
		method: 'none',
		notarize: false,
		supported: true,
		// Stops electron-builder from picking up an unrelated certificate
		// that happens to be installed on the build machine.
		env: { CSC_IDENTITY_AUTO_DISCOVERY: 'false' },
		configArgs: [],
		missing,
		warning
	};
}

/**
 * Windows: Azure Trusted Signing when its credentials are present, else a PFX
 * certificate, else unsigned. The Azure credentials stay in the environment
 * electron-builder inherits (the TrustedSigning module reads them from there);
 * only the non-secret account settings become `-c.win.azureSignOptions.*`.
 */
function resolveWindowsPlan(env: EnvLike): SigningPlan {
	const azureMissing = missingOf(env, AZURE_CREDENTIALS);
	if (azureMissing.length === 0) {
		const settingsMissing = missingOf(env, AZURE_SETTINGS);
		if (settingsMissing.length > 0) {
			// Credentials without the account settings is a broken configuration,
			// not a fork: say exactly which setting is missing.
			return unsignedWindowsPlan(
				settingsMissing,
				`UNSIGNED BUILD (win): Azure Trusted Signing credentials are set but these settings are missing: ${settingsMissing.join(', ')}.`
			);
		}
		const setting = (name: string): string => (env[name] as string).trim();
		return {
			os: 'win',
			signed: true,
			method: 'azure',
			notarize: false,
			supported: true,
			env: { CSC_IDENTITY_AUTO_DISCOVERY: 'false' },
			configArgs: [
				`-c.win.azureSignOptions.endpoint=${setting(SIGNING_ENV_VARS.azureEndpoint)}`,
				`-c.win.azureSignOptions.codeSigningAccountName=${setting(SIGNING_ENV_VARS.azureAccount)}`,
				`-c.win.azureSignOptions.certificateProfileName=${setting(SIGNING_ENV_VARS.azureProfile)}`,
				`-c.win.azureSignOptions.publisherName=${setting(SIGNING_ENV_VARS.windowsPublisherName)}`
			],
			missing: []
		};
	}

	const certificateMissing = missingOf(env, WINDOWS_CERTIFICATE);
	if (certificateMissing.length === 0) {
		return {
			os: 'win',
			signed: true,
			method: 'certificate',
			notarize: false,
			supported: true,
			env: {
				// electron-builder accepts base64 certificate content directly in *_CSC_LINK.
				WIN_CSC_LINK: env[SIGNING_ENV_VARS.windowsCertificate] as string,
				WIN_CSC_KEY_PASSWORD: env[SIGNING_ENV_VARS.windowsCertificatePassword] as string
			},
			configArgs: [],
			missing: []
		};
	}

	const missing = [...azureMissing, ...certificateMissing];
	return unsignedWindowsPlan(missing, unsignedWarning('win', missing));
}

/**
 * Resolve the signing plan for one target OS from an environment snapshot.
 * Pure: no filesystem, no process access.
 */
export function resolveSigningPlan(os: SigningTargetOs, env: EnvLike): SigningPlan {
	if (os === 'linux') {
		// electron-builder does not sign AppImage/deb artifacts; nothing to degrade.
		return {
			os,
			signed: false,
			method: 'none',
			notarize: false,
			supported: false,
			env: {},
			configArgs: [],
			missing: []
		};
	}

	if (os === 'win') {
		return resolveWindowsPlan(env);
	}

	const required = [SIGNING_ENV_VARS.macCertificate, SIGNING_ENV_VARS.macCertificatePassword];
	const missing = missingOf(env, required);
	if (missing.length > 0) {
		return {
			os,
			signed: false,
			method: 'none',
			notarize: false,
			supported: true,
			env: { CSC_IDENTITY_AUTO_DISCOVERY: 'false' },
			configArgs: ['-c.mac.notarize=false'],
			missing,
			warning: unsignedWarning(os, missing)
		};
	}

	const notarizeVars = [
		SIGNING_ENV_VARS.appleId,
		SIGNING_ENV_VARS.appleAppSpecificPassword,
		SIGNING_ENV_VARS.appleTeamId
	];
	const notarizeMissing = missingOf(env, notarizeVars);
	const notarize = notarizeMissing.length === 0;

	const plan: SigningPlan = {
		os,
		signed: true,
		method: 'certificate',
		notarize,
		supported: true,
		env: {
			CSC_LINK: env[SIGNING_ENV_VARS.macCertificate] as string,
			CSC_KEY_PASSWORD: env[SIGNING_ENV_VARS.macCertificatePassword] as string
		},
		configArgs: [`-c.mac.notarize=${notarize}`],
		missing: notarizeMissing
	};

	if (notarize) {
		plan.env.APPLE_ID = env[SIGNING_ENV_VARS.appleId] as string;
		plan.env.APPLE_APP_SPECIFIC_PASSWORD = env[SIGNING_ENV_VARS.appleAppSpecificPassword] as string;
		plan.env.APPLE_TEAM_ID = env[SIGNING_ENV_VARS.appleTeamId] as string;
	} else {
		plan.warning = [
			'SIGNED BUT NOT NOTARIZED (mac): the app is code-signed, but Apple notarization credentials are absent,',
			`so Gatekeeper will still warn on first launch. Missing repository secrets: ${notarizeMissing.join(', ')}.`
		].join(' ');
	}

	return plan;
}

/** Map a Node.js `process.platform` value to a packaging target OS. */
export function platformToTargetOs(platform: string): SigningTargetOs {
	if (platform === 'win32') {
		return 'win';
	}
	if (platform === 'darwin') {
		return 'mac';
	}
	return 'linux';
}

/** One-line, secret-free summary of a plan, suitable for CI logs. */
export function describeSigningPlan(plan: SigningPlan): string {
	if (!plan.supported) {
		return `[${plan.os}] code signing does not apply to this platform — artifacts are unsigned by design.`;
	}
	if (plan.signed && plan.notarize) {
		return `[${plan.os}] signing: ENABLED, notarization: ENABLED.`;
	}
	if (plan.signed && plan.method === 'azure') {
		return `[${plan.os}] signing: ENABLED (Azure Trusted Signing).`;
	}
	if (plan.signed && plan.os === 'win') {
		return `[${plan.os}] signing: ENABLED (certificate).`;
	}
	if (plan.signed) {
		return `[${plan.os}] signing: ENABLED, notarization: DISABLED.`;
	}
	return `[${plan.os}] signing: DISABLED (degraded to an unsigned build).`;
}
