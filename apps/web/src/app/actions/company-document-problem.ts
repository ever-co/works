import { ApiResponseError } from '@/lib/api/server-api';

/** Why a company document was not changed; the screen has a text for each. */
export type CompanyDocumentProblem =
    | 'conflict'
    | 'errorSignedOut'
    | 'errorForbidden'
    | 'errorMissing'
    | 'errorInvalid'
    | 'errorFailed';

const PROBLEM_BY_STATUS: Record<number, CompanyDocumentProblem> = {
    400: 'errorInvalid',
    401: 'errorSignedOut',
    403: 'errorForbidden',
    404: 'errorMissing',
    409: 'conflict',
    413: 'errorInvalid',
    422: 'errorInvalid',
    423: 'errorForbidden',
};

export function companyDocumentProblem(error: unknown): CompanyDocumentProblem {
    if (!(error instanceof ApiResponseError)) return 'errorFailed';
    return PROBLEM_BY_STATUS[error.statusCode] ?? 'errorFailed';
}
