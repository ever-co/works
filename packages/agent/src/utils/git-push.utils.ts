/** Was this push refused because the remote has commits the checkout does not (somebody pushed first)? */
export function isNonFastForwardPushError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return (
        message.includes('not a simple fast-forward') ||
        message.includes('non-fast-forward') ||
        message.includes('fetch first')
    );
}

/**
 * Can one more push after a pull get through this refusal? It can when somebody pushed first, and
 * when the server did not update the branch because it moved while the push was on its way ("One
 * or more branches were not updated: refs/heads/main: incorrect old value provided"). A refusal a
 * pull cannot mend, such as a protected branch, is refused the same way once more.
 */
export function canPushAgainAfterPull(error: unknown): boolean {
    if (isNonFastForwardPushError(error)) {
        return true;
    }
    const message = error instanceof Error ? error.message : String(error);
    return message.includes('One or more branches were not updated');
}
