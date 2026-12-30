import { captchaRefusal, captchaRefusalCode, describeCaptchaRefusal } from './captcha-refusal';

describe('captcha refusals', () => {
    it.each([
        [['missing-input-response'], 'captcha_missing'],
        [['timeout-or-duplicate'], 'captcha_expired'],
        [['already-seen-response'], 'captcha_expired'],
        [['invalid-input-response'], 'captcha_refused'],
        [['invalid-input-secret'], 'captcha_not_configured'],
        [['internal-error'], 'captcha_unavailable'],
        [['something-new'], 'captcha_refused'],
        [['something-new', 'timeout-or-duplicate'], 'captcha_expired'],
        [[], 'captcha_refused'],
        [undefined, 'captcha_refused'],
    ])('reads %j as %s', (providerCodes, expected) => {
        expect(captchaRefusalCode(providerCodes)).toBe(expected);
    });

    it('keeps the status and the fields clients already read, and adds the code', () => {
        const refusal = captchaRefusal('captcha_expired');
        expect(refusal.getStatus()).toBe(400);
        expect(refusal.getResponse()).toEqual({
            statusCode: 400,
            message: 'captcha verification failed',
            error: 'Bad Request',
            code: 'captcha_expired',
        });
    });

    it('describes a refusal for the log with both codes', () => {
        expect(
            describeCaptchaRefusal('captcha_expired', { errorCodes: ['timeout-or-duplicate'] }),
        ).toBe('code=captcha_expired provider=timeout-or-duplicate');
        expect(describeCaptchaRefusal('captcha_not_configured')).toBe(
            'code=captcha_not_configured provider=none',
        );
    });
});
