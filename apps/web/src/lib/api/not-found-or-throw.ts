import 'server-only';
import { notFound } from 'next/navigation';
import { UnusableAddressPartError } from '../utils/address-part';
import { ApiResponseError } from './server-api';

/**
 * 400 is an address with a malformed id. 403 (a record of somebody else) and 404 (none at all) have
 * to stay one page: a stranger must not learn from it that the record exists.
 */
const NOT_THERE_STATUSES: readonly number[] = [400, 403, 404];

/** True when there is nothing at this address for this person. */
export function isNotThere(error: unknown): boolean {
    if (error instanceof UnusableAddressPartError) return true;
    if (!(error instanceof ApiResponseError)) return false;
    return NOT_THERE_STATUSES.includes(error.statusCode);
}

/**
 * For the `catch` around the read a page cannot do without. Only an answer that the record is not
 * there shows the "Page not found" page. Everything else (no answer, a failure of the API) goes on
 * to the error page, which says so and offers to try again.
 */
export function notFoundOrThrow(error: unknown): never {
    if (isNotThere(error)) notFound();
    throw error;
}
