import type { TaskRefusalCode } from '@ever-works/contracts';

/**
 * The translated text for a Task refusal the API marked with a stable `code`, as a key under
 * `dashboard.tasksPage.refusal`. A refusal without a code, or with a code this list does not
 * know, gets no key: the page keeps the text it showed before.
 */
const REFUSAL_TEXT_KEYS = {
    TASK_BLOCKERS_OPEN: 'blockersOpen',
    TASK_MOVE_NOT_ALLOWED: 'moveNotAllowed',
    TASK_NOT_PERMITTED: 'notPermitted',
    TASK_APPROVAL_NOT_ASKED: 'approvalNotAsked',
    TASK_REVIEW_NOT_ASKED: 'reviewNotAsked',
    TASK_NOT_IN_REVIEW: 'notInReview',
    TASK_REVIEW_LIMIT_REACHED: 'reviewLimitReached',
    TASK_REVIEW_NOT_POSSIBLE: 'reviewNotPossible',
    TASK_REVIEW_TRY_LATER: 'reviewTryLater',
} as const satisfies Partial<Record<TaskRefusalCode, string>>;

const PART_NEEDS_WORK: TaskRefusalCode = 'TASK_PART_NEEDS_WORK';

/**
 * Whether the API refused a part of a Task because it shows its Work, which this reader of the
 * Task is not in. The Task itself stays open to them.
 */
export function isTaskPartRefusal(code: string | null | undefined): boolean {
    return code === PART_NEEDS_WORK;
}

const REPOSITORY_CLOSED: TaskRefusalCode = 'TASK_REPOSITORY_CLOSED';

/** Whether the reader's own account at the git provider does not open the Task's repository. */
export function isTaskRepositoryRefusal(code: string | null | undefined): boolean {
    return code === REPOSITORY_CLOSED;
}

type KnownRefusalCode = keyof typeof REFUSAL_TEXT_KEYS;

export type TaskRefusalTextKey = (typeof REFUSAL_TEXT_KEYS)[KnownRefusalCode];

function isKnownRefusalCode(code: string): code is KnownRefusalCode {
    return Object.hasOwn(REFUSAL_TEXT_KEYS, code);
}

export function taskRefusalTextKey(code: string | undefined): TaskRefusalTextKey | undefined {
    if (!code) return undefined;
    if (!isKnownRefusalCode(code)) return undefined;
    return REFUSAL_TEXT_KEYS[code];
}

interface TaskRefusal {
    readonly code?: string;
    readonly message?: string;
}

/**
 * The text a page shows for a refused move: the translated text of its code, else the server's
 * own reason, else the page's own text.
 */
export function taskRefusalText(
    refusal: TaskRefusal | null | undefined,
    translate: (key: TaskRefusalTextKey) => string,
    pageText: string,
): string {
    const key = taskRefusalTextKey(refusal?.code);
    if (key) return translate(key);
    if (refusal?.message) return refusal.message;
    return pageText;
}
