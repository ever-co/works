import { writeAgentFileAction } from '@/app/actions/agents';
import { readAgentFileAction } from '@/app/actions/agent-file-versions';
import type { AgentFileName } from '@/lib/api/agents';

/** What one save starts from: the text to save, and the text and hash the page last knew. */
export interface AgentFileSaveInput {
    text: string;
    savedText: string;
    hash: string;
    /** The person chose `text` over `savedText`, so that one has to stay a version. */
    keepReplaced: boolean;
}

export type AgentFileSaveOutcome =
    /** `replacedHash`: what the server held right before this save. */
    | { kind: 'saved'; hash: string; replacedHash: string }
    | { kind: 'changedElsewhere'; otherText: string; hash: string }
    | { kind: 'failed' };

/**
 * Save one file. The hash covers all five files of an Agent, so a refused save can also mean that
 * another file was saved meanwhile. Only a change of this file's own text is a conflict; otherwise
 * the save goes out once more with the new hash.
 */
export async function saveAgentFile(
    agentId: string,
    name: AgentFileName,
    { text, savedText, hash, keepReplaced }: AgentFileSaveInput,
): Promise<AgentFileSaveOutcome> {
    const first = await writeAgentFileAction(agentId, name, text, hash, keepReplaced);
    if (first.ok) return { kind: 'saved', hash: first.newHash, replacedHash: hash };
    if (!first.conflict) return { kind: 'failed' };

    const read = await readAgentFileAction(agentId, name);
    if (!read.ok) return { kind: 'failed' };
    const file = read.data;
    if (file.body === text) return { kind: 'saved', hash: file.hash, replacedHash: file.hash };
    if (file.body !== savedText) {
        return { kind: 'changedElsewhere', otherText: file.body, hash: file.hash };
    }

    const second = await writeAgentFileAction(agentId, name, text, file.hash, keepReplaced);
    if (second.ok) return { kind: 'saved', hash: second.newHash, replacedHash: file.hash };
    return { kind: 'failed' };
}
