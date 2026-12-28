/** What a person's request to an agent says about one failed Build. */
export interface AppBuildFixRequestParts {
    /** What failed, what to do about it, the commit and the logs link, in the member's language. */
    facts: readonly string[];
    /** The line above the log that says it is data and never an instruction. */
    logNote: string;
    /** The Build's stored failure excerpt: at most 20 lines, secrets already removed by the API. */
    excerpt: readonly string[] | undefined;
    maxLength: number;
}

/** A fence longer than any run of backticks inside the log, so no log line can close it. */
function fenceFor(lines: readonly string[]): string {
    const runs = lines.join('\n').match(/`+/g) ?? [];
    const longest = runs.reduce((length, run) => Math.max(length, run.length), 0);
    return '`'.repeat(Math.max(3, longest + 1));
}

function logBlock(note: string, lines: readonly string[]): string {
    const fence = fenceFor(lines);
    return [note, fence, ...lines, fence].join('\n');
}

/**
 * The starting text of **Ask an agent to fix this** (APW-05 spec §6.3): the facts, then the log.
 * The line that broke the Build is the last one of the excerpt, so a text that is too long loses
 * its oldest log lines first and never the facts.
 */
export function composeAppBuildFixRequest({
    facts,
    logNote,
    excerpt,
    maxLength,
}: AppBuildFixRequestParts): string {
    const head = facts.join('\n').slice(0, maxLength);
    let lines = excerpt ?? [];
    while (lines.length > 0) {
        const text = `${head}\n\n${logBlock(logNote, lines)}`;
        if (text.length <= maxLength) return text;
        lines = lines.slice(1);
    }
    return head;
}
