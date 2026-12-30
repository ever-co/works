import type { StepExecutionContext } from './step-execution-context.interface.js';

type BackgroundBlocks = Pick<StepExecutionContext, 'skillsPrompt' | 'kbPrompt' | 'memoryRecall'>;

/**
 * A system prompt followed by what the run should know: the Skills to work by, the Knowledge Base, then the
 * recalled memory.
 *
 * Call it after the variables of the template were filled in. The blocks hold text from documents, and a
 * `{placeholder}` in one of them must not be replaced.
 */
export function withBackground(systemPrompt: string, blocks: BackgroundBlocks | undefined): string {
	const parts = [systemPrompt, blocks?.skillsPrompt, blocks?.kbPrompt, blocks?.memoryRecall];
	return parts.filter(Boolean).join('\n\n');
}
