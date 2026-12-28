/** The API's cap for one label (`@MaxLength(80, { each: true })`). */
export const MAX_TASK_LABEL_LENGTH = 80;

export interface TaskLabelChange {
    readonly add: readonly string[];
    readonly remove: readonly string[];
}

/** Labels are found without regard to upper and lower case, so `bug` and `Bug` are one label. */
export function hasTaskLabel(labels: readonly string[], label: string): boolean {
    const wanted = label.toLowerCase();
    return labels.some((existing) => existing.toLowerCase() === wanted);
}

/** The labels in a typed line, separated by commas like in the New Task form. */
export function typedTaskLabels(text: string): string[] {
    const labels: string[] = [];
    for (const part of text.split(',')) {
        const label = part.trim().slice(0, MAX_TASK_LABEL_LENGTH).trim();
        const isNew = label !== '' && !hasTaskLabel(labels, label);
        if (isNew) labels.push(label);
    }
    return labels;
}

/** Whether `typedTaskLabels` shortens a label of this line. */
export function hasTooLongTaskLabel(text: string): boolean {
    return text.split(',').some((part) => part.trim().length > MAX_TASK_LABEL_LENGTH);
}

/** The API stores a Task without labels as `null`. */
export function taskLabelsAfter(
    labels: readonly string[] | null | undefined,
    change: TaskLabelChange,
): string[] | null {
    const kept = (labels ?? []).filter((label) => !change.remove.includes(label));
    const added = change.add.filter((label) => !hasTaskLabel(kept, label));
    const next = [...kept, ...added];
    if (next.length === 0) return null;
    return next;
}
