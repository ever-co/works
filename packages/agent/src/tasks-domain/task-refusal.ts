import type { HttpException } from '@nestjs/common';
import type { TaskRefusalCode } from '@ever-works/contracts';

type HttpExceptionClass<E extends HttpException> = new (
    response: string | Record<string, unknown>,
) => E;

/**
 * The exception a Task refusal threw before it had a code, with `code` added to the same body:
 * `statusCode`, `error` and `message` stay what every client already reads.
 */
export function taskRefusal<E extends HttpException>(
    Exception: HttpExceptionClass<E>,
    code: TaskRefusalCode,
    message: string,
): E {
    const body = new Exception(message).getResponse() as Record<string, unknown>;
    return new Exception({ ...body, code });
}
