/**
 * The details of a Task's Activity row, named with the Task's title so the row keeps a name after
 * the Task is renamed or deleted. A `title` the writer already put there stays as it is: the
 * created row's own, or the `{ before, after }` of a rename. A Task read without its title adds
 * nothing, so the row is still written.
 */
export function withTaskTitle(
    details: Record<string, unknown> | undefined,
    title: string | null | undefined,
): Record<string, unknown> {
    const named = { ...(details ?? {}) };
    const writerNamedIt = Object.prototype.hasOwnProperty.call(named, 'title');
    if (writerNamedIt || typeof title !== 'string') {
        return named;
    }
    const hasTitle = title.trim().length > 0;
    if (!hasTitle) {
        return named;
    }
    named.title = title;
    return named;
}
