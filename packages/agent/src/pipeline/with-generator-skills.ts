import type { Logger } from '@nestjs/common';
import { substituteVariables } from '@ever-works/plugin';
import type {
    AskJsonOptions,
    AskJsonResponse,
    FacadeOptions,
    IAiFacade,
    SchemaType,
    StepExecutionContext,
    WorkReference,
} from '@ever-works/plugin';
import type { GeneratorSkillsService } from '../skills/generator-skills.service';

/**
 * Skills feature: the skills block of this run, or `undefined`. A lookup that fails is logged and
 * the run goes on without skills.
 */
export async function resolveGeneratorSkillsSafe(
    generatorSkills: GeneratorSkillsService | undefined,
    work: WorkReference,
    logger: Pick<Logger, 'warn'>,
): Promise<string | undefined> {
    const userId = work.user?.id;
    if (!generatorSkills || !work.id || !userId) return undefined;
    try {
        return await generatorSkills.resolveForGeneration(userId, work.id);
    } catch (err) {
        logger.warn(
            `Generator skills resolution failed for work=${work.id}: ${(err as Error).message}. Continuing without skills.`,
        );
        return undefined;
    }
}

/**
 * Skills feature: the step context a generation run hands to its steps
 * when skills are bound for the generator: every `askJson` instruction
 * ends with the skills block. Pipelines send their instructions through
 * `askJson` only; the chat-completion methods stay as they are.
 *
 * Variables are substituted first, then the block is appended, so a
 * `{word}` written inside a skill is never read as a template variable.
 * With no block, the context is returned as it is.
 */
export function withGeneratorSkills(
    execContext: StepExecutionContext,
    skillsBlock: string | undefined,
): StepExecutionContext {
    if (!skillsBlock) return execContext;
    return { ...execContext, aiFacade: appendSkillsToAskJson(execContext.aiFacade, skillsBlock) };
}

/**
 * Skills feature: the context handed to a pipeline that runs itself. It sends its instructions
 * through its own client, so it gets the skills block and adds it to them itself.
 */
export function withSkillsPrompt(
    execContext: StepExecutionContext,
    skillsPrompt: string | undefined,
): StepExecutionContext {
    if (!skillsPrompt) return execContext;
    return { ...execContext, skillsPrompt };
}

function appendSkillsToAskJson(aiFacade: IAiFacade, skillsBlock: string): IAiFacade {
    return {
        ...aiFacade,
        askJson: <T, Template extends string = string>(
            promptTemplate: Template,
            schema: SchemaType<T>,
            options: AskJsonOptions<Template> | undefined,
            facadeOptions: FacadeOptions,
        ): Promise<AskJsonResponse<T>> => {
            const { variables, ...forwarded } = options ?? {};
            const prompt = substituteVariables(promptTemplate, variables);
            return aiFacade.askJson(
                `${prompt}\n\n${skillsBlock}`,
                schema,
                forwarded,
                facadeOptions,
            );
        },
    };
}
