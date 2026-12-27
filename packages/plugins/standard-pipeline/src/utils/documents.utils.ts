import { substituteVariables, withBackground } from '@ever-works/plugin';
import type {
	AskJsonOptions,
	AskJsonResponse,
	FacadeOptions,
	IAiFacade,
	SchemaType,
	StepExecutionContext
} from '@ever-works/plugin';

/**
 * The AI facade of a step that reads the documents of the Work: every `askJson` instruction ends with
 * `documentsTask`, which says what to do with them, and the documents. Without documents it is the step's own
 * facade.
 *
 * The variables are filled in first, so a `{word}` in a document is never read as one of them.
 *
 * Only for calls whose number does not grow with the run. A call per page or per item would pay for the whole block
 * each time: those get what the documents add through the prompt, see `documentBrief` in `prompt-processing.step.ts`.
 */
export function aiFacadeWithDocuments(execContext: StepExecutionContext, documentsTask: string): IAiFacade {
	const { aiFacade, kbPrompt } = execContext;
	if (!kbPrompt) return aiFacade;

	return {
		...aiFacade,
		askJson: <T, Template extends string = string>(
			promptTemplate: Template,
			schema: SchemaType<T>,
			options: AskJsonOptions<Template> | undefined,
			facadeOptions: FacadeOptions
		): Promise<AskJsonResponse<T>> => {
			const { variables, ...forwarded } = options ?? {};
			const instruction = substituteVariables(promptTemplate, variables);
			const prompt = withBackground(`${instruction}\n\n${documentsTask}`, { kbPrompt });
			return aiFacade.askJson(prompt, schema, forwarded, facadeOptions);
		}
	};
}
