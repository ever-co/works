import { BUNDLED_TENANT_JOB_RUNTIME_PROVIDERS } from './constants';

/**
 * The boot warning for an `EVER_WORKS_JOB_RUNTIME` value the API does not recognise. The valid ids
 * come from the bundled provider list, so a runtime added there is offered here too.
 */
export function unrecognisedJobRuntimeWarning(requestedRaw: string, activeRuntime: string): string {
    const validIds = BUNDLED_TENANT_JOB_RUNTIME_PROVIDERS.join(' | ');
    return (
        `EVER_WORKS_JOB_RUNTIME='${requestedRaw}' is not a recognised provider id; ` +
        `falling back to the default ('${activeRuntime}'). ` +
        `Valid ids: ${validIds}. ` +
        `See docs/specs/architecture/job-runtime-providers.md §4.`
    );
}
