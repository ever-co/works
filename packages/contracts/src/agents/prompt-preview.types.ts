/**
 * `POST /api/agents/:id/dry-run`: what "Run now" would send to the model
 * (`docs/specs/features/agents/spec.md` 5.10). Nothing is sent to build it.
 */

/** The parts of the text an Agent is sent. The first eleven are the recipe of the prompt assembler. */
export type AgentPromptPartName =
	| 'identity'
	| 'role'
	| 'capabilities'
	| 'operating-loop'
	| 'tools'
	| 'skills'
	| 'scope-advanced-prompts'
	| 'scope-context'
	| 'recent-activity'
	| 'recent-runs'
	| 'output-contract'
	| 'company-vision'
	| 'memory-facts'
	| 'files';

export interface AgentPromptPart {
	name: AgentPromptPartName;
	/** An estimate, as everywhere in a prompt: four characters are one token. */
	tokens: number;
	/** Set only for a part that lost its beginning to fit. */
	originalTokens: number | null;
}

/**
 * `no-room`: it did not fit into the Agent's limit for Skills. `no-tools`: the
 * Agent may use none of the tools it is written for.
 */
export type AgentPromptSkillStatus = 'included' | 'no-room' | 'no-tools';

export interface AgentPromptSkill {
	slug: string;
	status: AgentPromptSkillStatus;
	tokens: number;
}

export interface AgentPromptPreview {
	/** Secrets are taken out, as in a run log. */
	systemMessage: string;
	userMessage: string;
	/** Only the parts that have text, in the order the Agent reads them. */
	parts: AgentPromptPart[];
	/** Set when all parts together were too long: the text then lost its beginning. */
	cutFromStart: { originalTokens: number; maxTokens: number } | null;
	systemTokens: number;
	userTokens: number;
	/** The description of the tools travels beside the text. */
	toolTokens: number;
	totalTokens: number;
	skills: AgentPromptSkill[];
	/** Names of the tools the run is offered, without those of connected tool servers. */
	tools: string[];
	/** Facts that match by meaning are found by a model, so only a run can add them. */
	factsAreChosenLater: boolean;
	/** `null` when no AI provider is set up: a run would fail. */
	provider: { id: string; name: string } | null;
	/** `null` when the provider picks its own default model. */
	modelId: string | null;
	/** Of the first call to the model. `null` when no price is known, never 0. */
	inputCostUsd: number | null;
}
