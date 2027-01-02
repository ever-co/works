/** Endings, so that `newPassword`, `captchaToken` and `X-Api-Key` count as well as the bare word. */
const SECRET_ENDINGS = [
    'password',
    'passphrase',
    'token',
    'secret',
    'apikey',
    'accesskey',
    'privatekey',
    'authorization',
    'cookie',
    'kubeconfig',
] as const;

/** Whole names only: `hasCredentials` or `secretsSyncedAt` say nothing secret. */
const SECRET_NAMES: ReadonlySet<string> = new Set([
    'bearer',
    'credential',
    'credentials',
    'secrets',
    'secretsettings',
]);

/** Whether a body field or a header with this name carries a secret. */
export function isSecretKey(key: string): boolean {
    const name = key.toLowerCase().replace(/[_-]/g, '');
    return SECRET_NAMES.has(name) || SECRET_ENDINGS.some((ending) => name.endsWith(ending));
}
