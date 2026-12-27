import { HttpException, HttpStatus, SetMetadata } from '@nestjs/common';

export const THROTTLE_REFUSAL = Symbol('throttleRefusal');

/** Names the `429` of a route: its body then carries this `code` and `retryAfterSeconds`. */
export const ThrottleRefusal = (code: string) => SetMetadata(THROTTLE_REFUSAL, code);

/** The body the throttler always sent. */
const THROTTLED_MESSAGE = 'ThrottlerException: Too Many Requests';

/** The throttler's `429`, plus which limit it was and how long to wait. */
export class NamedThrottleException extends HttpException {
    readonly retryAfterSeconds: number;

    constructor(code: string, secondsToWait: number, message = THROTTLED_MESSAGE) {
        const retryAfterSeconds = Math.max(1, Math.ceil(secondsToWait));
        const statusCode = HttpStatus.TOO_MANY_REQUESTS;
        super({ statusCode, message, code, retryAfterSeconds }, statusCode);
        this.retryAfterSeconds = retryAfterSeconds;
    }
}
