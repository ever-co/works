import { BadRequestException } from '@nestjs/common';
import type { CaptchaVerifyResult } from './captcha-verifier.service';

/**
 * Why a captcha check refused a request, for the client and for the log:
 *  - `captcha_missing`: no token was sent (the widget never answered).
 *  - `captcha_expired`: the token was used before or is too old; a new one helps.
 *  - `captcha_refused`: the provider does not accept the token.
 *  - `captcha_unavailable`: the provider itself failed; a later try helps.
 *  - `captcha_not_configured`: this server's own set-up is missing or wrong.
 */
export type CaptchaRefusalCode =
    | 'captcha_missing'
    | 'captcha_expired'
    | 'captcha_refused'
    | 'captcha_unavailable'
    | 'captcha_not_configured';

/** What Turnstile, hCaptcha and reCAPTCHA call each case in `error-codes`. */
const REFUSAL_BY_PROVIDER_CODE: Readonly<Record<string, CaptchaRefusalCode>> = {
    'missing-input-secret': 'captcha_not_configured',
    'invalid-input-secret': 'captcha_not_configured',
    'sitekey-secret-mismatch': 'captcha_not_configured',
    'missing-input-response': 'captcha_missing',
    'timeout-or-duplicate': 'captcha_expired',
    'expired-input-response': 'captcha_expired',
    'already-seen-response': 'captcha_expired',
    'internal-error': 'captcha_unavailable',
};

export function captchaRefusalCode(
    providerCodes: readonly string[] | undefined,
): CaptchaRefusalCode {
    for (const providerCode of providerCodes ?? []) {
        const refusal = REFUSAL_BY_PROVIDER_CODE[providerCode];
        if (refusal) return refusal;
    }
    return 'captcha_refused';
}

/** The `400` of a refused captcha check: the body it always had, plus `code`. */
export function captchaRefusal(
    code: CaptchaRefusalCode,
    message = 'captcha verification failed',
): BadRequestException {
    return new BadRequestException({ statusCode: 400, message, error: 'Bad Request', code });
}

/** One log line that names the refusal and the provider's own codes, never the token. */
export function describeCaptchaRefusal(
    code: CaptchaRefusalCode,
    result?: Pick<CaptchaVerifyResult, 'errorCodes'>,
): string {
    const providerCodes = result?.errorCodes?.join(',') || 'none';
    return `code=${code} provider=${providerCodes}`;
}
