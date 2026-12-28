import { Injectable, Logger } from '@nestjs/common';
import type { AgentPromptPart, AgentPromptPreview } from '@ever-works/contracts';
import type { Agent } from '../entities/agent.entity';
import { AiFacadeService, type ChatModelChoice } from '../facades/ai.facade';
import { redactSecrets } from '../utils/secret-scan';
import { AgentRunService } from './agent-run.service';
import { estimateTokens, type AssemblyTruncation } from './prompt-assembler.service';
import type { RunNowPreview } from './run-prompt';

/** Longest time the price of a model may hold up a preview. */
const PRICE_TIMEOUT_MS = 4_000;

/**
 * agents/spec.md 5.10: what "Run now" would send, for a person who works on the
 * instructions of an Agent. No model is called, no run is stored and nothing
 * counts against a budget.
 */
@Injectable()
export class AgentPromptPreviewService {
    private readonly logger = new Logger(AgentPromptPreviewService.name);

    constructor(
        private readonly runs: AgentRunService,
        private readonly ai: AiFacadeService,
    ) {}

    /** `null` when the Agent does not exist or is not this person's. */
    async preview(agentId: string, userId: string): Promise<AgentPromptPreview | null> {
        const built = await this.runs.previewRunNow(agentId, userId);
        if (!built) return null;

        const { systemMessage, userMessage } = built.prompt;
        const systemTokens = estimateTokens(systemMessage);
        const userTokens = estimateTokens(userMessage);
        const toolTokens = tokensOfTools(built.tools);
        const totalTokens = systemTokens + userTokens + toolTokens;
        const model = await this.modelOf(built.agent);
        return {
            systemMessage: redactSecrets(systemMessage).cleaned,
            userMessage: redactSecrets(userMessage).cleaned,
            parts: partsOf(built),
            cutFromStart: cutFromStart(built.prompt.truncations),
            systemTokens,
            userTokens,
            toolTokens,
            totalTokens,
            skills: built.skills,
            tools: built.tools.map((tool) => tool.name),
            factsAreChosenLater: built.factsAreChosenLater,
            provider: model ? { id: model.providerId, name: model.providerName } : null,
            modelId: model?.modelId ?? null,
            inputCostUsd: await this.inputCostUsd(built.agent, model, totalTokens),
        };
    }

    private async modelOf(agent: Agent): Promise<ChatModelChoice | null> {
        try {
            return await this.ai.describeChatModel(
                { model: agent.modelId ?? undefined },
                {
                    userId: agent.userId,
                    workId: agent.workId ?? undefined,
                    agentId: agent.id,
                    providerOverride: agent.aiProviderId ?? undefined,
                },
            );
        } catch (error) {
            this.logger.debug(`Agent ${agent.id}: no AI provider for a preview: ${error}`);
            return null;
        }
    }

    /** A price of 0 is a model that is not paid by the token here, so it is no price either. */
    private async inputCostUsd(
        agent: Agent,
        model: ChatModelChoice | null,
        tokens: number,
    ): Promise<number | null> {
        if (!model?.modelId) return null;
        const asked = this.ai.resolveModelMetadata(model.modelId, {
            userId: agent.userId,
            workId: agent.workId ?? undefined,
            providerOverride: model.providerId,
        });
        const metadata = await withinTime(asked, PRICE_TIMEOUT_MS);
        const price = metadata?.inputCostPer1k;
        if (!price || price < 0) return null;
        return (tokens * price) / 1000;
    }
}

function tokensOfTools(tools: RunNowPreview['tools']): number {
    if (tools.length === 0) return 0;
    return estimateTokens(JSON.stringify(tools));
}

function partsOf({ prompt, appended }: RunNowPreview): AgentPromptPart[] {
    const shortened = prompt.truncations.filter((cut) => !isCutOfWholeText(cut));
    const originalTokens = new Map(shortened.map((cut) => [cut.segment, cut.originalTokens]));
    const written = prompt.segments.filter((segment) => segment.included);
    return [
        ...written.map(({ name, tokens }) => ({
            name,
            tokens,
            originalTokens: originalTokens.get(name) ?? null,
        })),
        ...appended.map(({ name, tokens }) => ({ name, tokens, originalTokens: null })),
    ];
}

function cutFromStart(truncations: AssemblyTruncation[]): AgentPromptPreview['cutFromStart'] {
    const cut = truncations.find(isCutOfWholeText);
    if (!cut) return null;
    return { originalTokens: cut.originalTokens, maxTokens: cut.capTokens };
}

/** The assembler books the cut of the whole text on `identity`, a part it never cuts alone. */
function isCutOfWholeText(cut: AssemblyTruncation): boolean {
    return cut.segment === 'identity';
}

/** `null` when `work` fails or takes longer. */
async function withinTime<T>(work: Promise<T>, milliseconds: number): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooLate = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), milliseconds);
    });
    try {
        return await Promise.race([work, tooLate]);
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}
