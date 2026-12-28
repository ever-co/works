import { readFileSync } from 'node:fs';
import { validateGenerationPrompt } from '@ever-works/cli-shared';
import { getSelectableCategories } from '@ever-works/plugin';
import type { GenerationMethod, ProvidersDto } from '../../services/api.service';
import {
    checkOption,
    refuseProblems,
    type OptionProblem,
    type ScriptOptions,
} from '../../utils/script-command';
import { readPairs, type NamedText } from './command-line-values';
import { readMethod } from './generation-method';

export interface GenerateOptions extends ScriptOptions {
    prompt?: string;
    promptFile?: string;
    method?: string;
    provider?: string[];
    field?: string[];
    pullRequest?: boolean;
    wait?: boolean;
}

/** What the command line says about a generation. The rest is asked, or takes its usual value. */
export interface GivenGeneration {
    prompt?: string;
    method?: GenerationMethod;
    pullRequest?: boolean;
    providers: Partial<ProvidersDto>;
    fields: NamedText[];
}

const CAPABILITIES = getSelectableCategories().map((category) => category.capability);

export const PROVIDER_HELP = `Plugin for one capability: ${CAPABILITIES.join(', ')}. Can be repeated`;

function readPrompt(options: GenerateOptions): { prompt?: string; problems: OptionProblem[] } {
    const { prompt, promptFile } = options;
    if (promptFile === undefined) {
        const text = prompt?.trim();
        return { prompt: text, problems: checkOption('--prompt', text, validateGenerationPrompt) };
    }
    const option = '--prompt-file';
    if (prompt !== undefined) {
        return { problems: [{ option, message: 'Give --prompt or --prompt-file, not both' }] };
    }
    try {
        const text = readFileSync(promptFile, 'utf8').trim();
        return { prompt: text, problems: checkOption(option, text, validateGenerationPrompt) };
    } catch (error) {
        return { problems: [{ option, message: `Cannot read the file: ${error.message}` }] };
    }
}

function readProviders(pairs: string[] | undefined): {
    providers: Partial<ProvidersDto>;
    problems: OptionProblem[];
} {
    const option = '--provider';
    const read = readPairs(option, pairs);
    const problems = [...read.problems];
    const providers: Partial<ProvidersDto> = {};
    for (const { name, text } of read.pairs) {
        const category = getSelectableCategories().find(
            ({ capability, uiKey }) => capability === name || uiKey === name,
        );
        if (!category) {
            const message = `There is no capability "${name}". Use one of: ${CAPABILITIES.join(', ')}`;
            problems.push({ option, message });
            continue;
        }
        providers[category.uiKey as keyof ProvidersDto] = text;
    }
    return { providers, problems };
}

export function readGivenGeneration(options: GenerateOptions): GivenGeneration {
    const method = readMethod(options.method);
    const { prompt, problems } = readPrompt(options);
    const providers = readProviders(options.provider);
    const fields = readPairs('--field', options.field);
    refuseProblems([...problems, ...providers.problems, ...fields.problems]);

    return {
        prompt,
        method,
        pullRequest: options.pullRequest,
        providers: providers.providers,
        fields: fields.pairs,
    };
}
