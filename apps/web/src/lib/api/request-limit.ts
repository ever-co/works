/** What `@nestjs/throttler` answers with. A route with a reason of its own sends another text. */
const REQUEST_LIMIT_TEXT = 'ThrottlerException: Too Many Requests';

/** Whether the API refused a request only because too many came in a short time. */
export function isRequestLimit(status: number, message: string | null): boolean {
    return status === 429 && message === REQUEST_LIMIT_TEXT;
}
