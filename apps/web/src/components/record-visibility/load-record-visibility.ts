import { getRecordVisibilityAction } from '@/app/actions/record-visibility';
import type { RecordAggregate, RecordVisibilityView } from '@/lib/record-visibility';

const LOAD_LIMIT_MS = 20_000;

/**
 * Reads who can see a record, until the returned function is called. No answer within the limit counts
 * as a failure, so that a form does not wait for ever. An answer that comes later still arrives.
 */
export function loadRecordVisibility(
    aggregate: RecordAggregate,
    id: string,
    onLoaded: (view: RecordVisibilityView) => void,
    onFailed: () => void,
): () => void {
    let isStopped = false;
    const fail = () => {
        if (!isStopped) onFailed();
    };
    const limit = setTimeout(fail, LOAD_LIMIT_MS);

    getRecordVisibilityAction(aggregate, id)
        .then((view) => {
            if (isStopped) return;
            if (view === null) {
                onFailed();
                return;
            }
            onLoaded(view);
        })
        .catch(fail)
        .finally(() => clearTimeout(limit));

    return () => {
        isStopped = true;
        clearTimeout(limit);
    };
}
