import type {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    HttpException,
} from '@nestjs/common';
import type { TaskRefusalCode } from '@ever-works/contracts';

/** The exceptions a Task refusal is answered with. */
export type TaskRefusalException =
    typeof BadRequestException | typeof ConflictException | typeof ForbiddenException;

/**
 * The exception a Task refusal threw before it had a code, with `code` added to the same body:
 * `statusCode`, `error` and `message` stay what every client already reads.
 */
export function taskRefusal(
    Exception: TaskRefusalException,
    code: TaskRefusalCode,
    message: string,
): HttpException {
    const body = new Exception(message).getResponse() as Record<string, unknown>;
    return new Exception({ ...body, code });
}
