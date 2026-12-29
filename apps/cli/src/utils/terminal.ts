/** Whether a question would reach a person: never with `--json`, and never without a terminal. */
export function canAsk(json: boolean): boolean {
    return !json && Boolean(process.stdin.isTTY);
}
