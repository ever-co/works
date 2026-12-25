import type { KbContextBundleData } from '@ever-works/contracts';
import { untrustedPreamble } from '../utils/untrusted-content';
import { kbDocumentsInPromptOrder } from './kb-context-bundle';
import { formatKbContext } from './kb-prompt-formatter';

export const KB_GENERATION_PREAMBLE =
    `${untrustedPreamble("this Work's knowledge base")} It is the kb-tagged block that follows. ` +
    'Take the facts, names, terms, tone of voice and legal limits of what you write from it.';

/** What a generation is told about the Work's Knowledge Base; `undefined` when it has nothing to say. */
export function kbGenerationPrompt(bundle: KbContextBundleData | undefined): string | undefined {
    if (!bundle) return undefined;
    const documents = kbDocumentsInPromptOrder(bundle);
    if (documents.length === 0) return undefined;
    return `${KB_GENERATION_PREAMBLE}\n${formatKbContext(documents)}`;
}
