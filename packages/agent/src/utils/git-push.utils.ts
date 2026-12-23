/** Was this push refused because the remote has commits the checkout does not (somebody pushed first)? */
export function isNonFastForwardPushError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return (
        message.includes('not a simple fast-forward') ||
        message.includes('non-fast-forward') ||
        message.includes('fetch first')
    );
}
