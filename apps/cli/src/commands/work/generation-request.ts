import chalk from 'chalk';
import ora from 'ora';
import type { Work } from '@ever-works/cli-shared';
import {
    buildSelectedProviders,
    findUnconfiguredProviders,
    getSelectableCategories,
} from '@ever-works/plugin';
import {
    getApiService,
    GenerationMethod,
    WebsiteRepositoryCreationMethod,
    type CreateItemsGeneratorDto,
    type GeneratorFormSchema,
    type ProvidersDto,
    type WorkConfig,
} from '../../services/api.service';
import {
    asksNothing,
    CommandRefusal,
    refuseProblems,
    type OptionProblem,
    type Print,
    type ScriptOptions,
} from '../../utils/script-command';
import { GeneratePromptService, usualPipeline } from './generate-prompt.service';
import type { GivenGeneration } from './generation-options';
import {
    fillFields,
    findMissingFields,
    readGivenFields,
    uniqueFields,
    type FieldValues,
} from './generator-fields';
import { requireProvider } from './providers';

/** What the last generation of the Work was asked. Empty for a Work without one. */
interface LastGeneration {
    exists: boolean;
    prompt?: string;
    request?: CreateItemsGeneratorDto;
}

function readLast(config: WorkConfig | null): LastGeneration {
    return {
        exists: Boolean(config?.metadata),
        prompt: config?.metadata?.initial_prompt || undefined,
        request: config?.metadata?.last_request_data,
    };
}

async function loadForm(workId: string): Promise<{
    last: LastGeneration;
    schema: GeneratorFormSchema;
}> {
    const spinner = ora('Loading generator configuration...').start();
    try {
        const [config, schema] = await Promise.all([
            getApiService().getWorkConfig(workId),
            getApiService().getGeneratorFormSchema(workId),
        ]);
        spinner.succeed('Generator configuration loaded');
        return { last: readLast(config), schema };
    } catch (error) {
        spinner.fail('Failed to load the generator configuration');
        throw error;
    }
}

/** The form of one pipeline: only its own questions and the capabilities it uses. */
async function loadPipelineForm(workId: string, pipelineId: string): Promise<GeneratorFormSchema> {
    const spinner = ora('Loading pipeline configuration...').start();
    try {
        const schema = await getApiService().getGeneratorFormSchema(workId, pipelineId);
        spinner.succeed('Pipeline configuration loaded');
        return schema;
    } catch (error) {
        spinner.fail('Failed to load the pipeline configuration');
        throw error;
    }
}

/** Stops when a plugin named with `--provider` is unknown, not configured or of no use here. */
function checkProviders(providers: Partial<ProvidersDto>, schema: GeneratorFormSchema): void {
    for (const { capability, uiKey } of getSelectableCategories()) {
        const id = providers[uiKey as keyof ProvidersDto];
        if (id === undefined) {
            continue;
        }
        const offered = schema.providers[uiKey as keyof GeneratorFormSchema['providers']] ?? [];
        if (offered.length === 0) {
            throw new CommandRefusal(
                'invalid',
                `--provider: this pipeline takes no ${capability} plugin.`,
                { option: '--provider' },
            );
        }
        const choices = offered.map((option) => ({
            id: option.id,
            name: option.name,
            enabled: option.configured,
        }));
        requireProvider({ option: '--provider', kind: `${capability} plugin`, id }, choices);
    }
}

async function choosePipeline(
    schema: GeneratorFormSchema,
    last: LastGeneration,
    given: GivenGeneration,
    options: ScriptOptions,
): Promise<string | null> {
    const named = given.providers.pipeline;
    if (named !== undefined) {
        checkProviders({ pipeline: named }, schema);
        return named;
    }
    const lastProviders = last.request?.providers;
    const resolved = schema.resolvedPipelineId || undefined;
    if (asksNothing(options)) {
        return usualPipeline(schema, lastProviders?.pipeline, resolved);
    }
    const prompts = new GeneratePromptService();
    const { pipelineId } = await prompts.promptPipelineSelection(schema, lastProviders, resolved);
    return pipelineId;
}

/** The plugins of the last generation that can still be chosen, like the question suggests them. */
function keepLastProviders(
    schema: GeneratorFormSchema,
    last: Partial<ProvidersDto> = {},
): Partial<ProvidersDto> {
    const kept: Partial<ProvidersDto> = {};
    for (const { uiKey } of getSelectableCategories()) {
        const key = uiKey as keyof ProvidersDto;
        const offered = schema.providers[key] ?? [];
        const isUsable = offered.some((option) => option.id === last[key] && option.configured);
        if (isUsable && key !== 'pipeline') {
            kept[key] = last[key];
        }
    }
    return kept;
}

interface Form {
    schema: GeneratorFormSchema;
    last: LastGeneration;
    pipelineId: string | null;
}

/** The suggested values of the form: its own, then those of the last run of the same pipeline. */
function suggestValues({ schema, last, pipelineId }: Form): FieldValues {
    const suggested: FieldValues = { ...schema.defaultValues };
    const lastPipelineId = last.request?.providers?.pipeline || null;
    const isSamePipeline = (pipelineId || 'default') === (lastPipelineId || 'default');
    if (isSamePipeline && last.request?.pluginConfig) {
        Object.assign(suggested, last.request.pluginConfig);
    }
    return suggested;
}

/**
 * Sanitize plugin config values before sending to API.
 * Mirrors web's sanitizePluginConfig in apps/web/src/app/actions/dashboard/generator.ts
 */
function sanitizePluginConfig(config: Record<string, unknown>): Record<string, unknown> {
    const sanitized: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(config)) {
        if (value === undefined || value === null) {
            continue;
        }

        // String arrays (categories, keywords, tags, etc.)
        if (Array.isArray(value) && value.every((v) => typeof v === 'string')) {
            if (key.includes('url')) {
                // URL arrays get trimmed only
                sanitized[key] = (value as string[]).map((v) => v.trim()).filter(Boolean);
            } else {
                // Other string arrays get trimmed and cleaned
                sanitized[key] = (value as string[])
                    .map((v) => v.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim())
                    .filter(Boolean);
            }
            // Security: strip control characters from plain scalar string values so
            // plugin text/textarea/url/email fields cannot smuggle null bytes or
            // ANSI escape sequences into the backend or LLM prompt pipeline.
        } else if (typeof value === 'string') {
            sanitized[key] = value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
        } else {
            sanitized[key] = value;
        }
    }

    return sanitized;
}

interface Answers {
    prompt: string;
    providers: Partial<ProvidersDto>;
    values: FieldValues;
}

/** Names what a script left out, all of it at once. */
function requireAnswers(prompt: string | undefined, missingFields: OptionProblem[]): string {
    const problems = [...missingFields];
    if (!prompt) {
        const message = 'Say what to generate, here or in a file with --prompt-file';
        problems.unshift({ option: '--prompt', message });
    }
    refuseProblems(problems);
    return prompt!;
}

async function readAnswers(
    work: Work,
    form: Form,
    given: GivenGeneration,
    options: ScriptOptions,
): Promise<Answers> {
    const { schema, last } = form;
    checkProviders(given.providers, schema);
    const fields = uniqueFields(schema.pluginFields ?? []);
    const givenFields = readGivenFields(fields, given.fields);
    refuseProblems(givenFields.problems);

    const suggested = suggestValues(form);
    const lastProviders = last.request?.providers;

    if (asksNothing(options)) {
        const values = fillFields(fields, suggested, givenFields.values);
        const missing = findMissingFields(fields, values);
        const prompt = requireAnswers(given.prompt ?? last.prompt, missing);
        const providers = { ...keepLastProviders(schema, lastProviders), ...given.providers };
        return { prompt, providers, values };
    }

    const prompts = new GeneratePromptService();
    const providers = await prompts.promptIndividualProviders(
        schema,
        lastProviders,
        given.providers,
    );
    let prompt = given.prompt;
    if (prompt === undefined) {
        const required = await prompts.promptRequiredFields(work.name, last.prompt);
        prompt = required.prompt;
    }
    const values = await prompts.promptDynamicFields(
        fields,
        schema.pluginGroups,
        suggested,
        givenFields.values,
    );
    return { prompt, providers, values };
}

type RunOptions = Required<
    Pick<
        CreateItemsGeneratorDto,
        'generation_method' | 'update_with_pull_request' | 'website_repository_creation_method'
    >
>;

/**
 * A new Work has nothing to recreate or to compare in a pull request, so nothing is asked, as in
 * the web application.
 */
async function readRunOptions(
    last: LastGeneration,
    given: GivenGeneration,
    options: ScriptOptions,
): Promise<RunOptions> {
    const named = {
        generation_method: given.method,
        update_with_pull_request: given.pullRequest,
    };
    const isAsked = last.exists && !asksNothing(options);
    if (isAsked) {
        return new GeneratePromptService().promptGenerationOptions(last.request, named);
    }
    return {
        generation_method: named.generation_method ?? GenerationMethod.CREATE_UPDATE,
        update_with_pull_request:
            named.update_with_pull_request ?? last.request?.update_with_pull_request ?? false,
        website_repository_creation_method:
            last.request?.website_repository_creation_method ||
            WebsiteRepositoryCreationMethod.CREATE_USING_TEMPLATE,
    };
}

/** Everything a generation needs: what the command line says, then the answers or usual values. */
export async function buildGenerationRequest(
    work: Work,
    given: GivenGeneration,
    options: ScriptOptions,
    print: Print,
): Promise<CreateItemsGeneratorDto> {
    const { last, schema: firstSchema } = await loadForm(work.id);
    print(chalk.cyan('\nGeneration Configuration'));

    const pipelineId = await choosePipeline(firstSchema, last, given, options);
    let schema = firstSchema;
    if (pipelineId) {
        schema = await loadPipelineForm(work.id, pipelineId);
    }

    const answers = await readAnswers(work, { schema, last, pipelineId }, given, options);
    const selections = { ...answers.providers };
    if (pipelineId) {
        selections.pipeline = pipelineId;
    }
    const unconfigured = findUnconfiguredProviders(selections, schema);
    if (unconfigured.length > 0) {
        throw new CommandRefusal(
            'operation_failed',
            `Unconfigured providers: ${unconfigured.join(', ')}. Configure them in Settings > Plugins before generating.`,
        );
    }

    const runOptions = await readRunOptions(last, given, options);
    const pluginConfig = sanitizePluginConfig(answers.values);
    const request: CreateItemsGeneratorDto = {
        name: work.name,
        prompt: answers.prompt,
        ...runOptions,
        providers: buildSelectedProviders(selections, schema),
    };
    if (Object.keys(pluginConfig).length > 0) {
        request.pluginConfig = pluginConfig;
    }
    return request;
}
