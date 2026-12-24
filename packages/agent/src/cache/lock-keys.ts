/**
 * How the keys of the locks begin that live in the `cache_entries` table, next to the cached reads.
 * A lock belongs to whoever runs, so clearing cached reads must never remove one.
 */
export const TASK_LOCK_KEY_PREFIX = 'task-lock:';
export const COMPARISON_LOCK_KEY_PREFIX = 'comparison-generation-lock:';

export const LOCK_KEY_PREFIXES = [TASK_LOCK_KEY_PREFIX, COMPARISON_LOCK_KEY_PREFIX];
