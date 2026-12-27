import { isSecretKey } from '../secret-key';

describe('isSecretKey', () => {
    it.each([
        'password',
        'newPassword',
        'POSTGRES_PASSWORD',
        'token',
        'captchaToken',
        'refresh_token',
        'webhookSecret',
        'client-secret',
        'apiKey',
        'X-Api-Key',
        'secretAccessKey',
        'Authorization',
        'Cookie',
        'credentials',
        'secretSettings',
    ])('knows that %s is a secret', (key) => {
        expect(isSecretKey(key)).toBe(true);
    });

    it.each([
        'prompt',
        'maxTokens',
        'totalTokens',
        'tokenExpiresAt',
        'hasCredentials',
        'secretsSyncedAtEpochMs',
        'clientSecretSet',
        'key',
    ])('keeps %s', (key) => {
        expect(isSecretKey(key)).toBe(false);
    });
});
