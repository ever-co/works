import { Command } from 'commander';
import chalk from 'chalk';
import { GenerateStatusType, type Work } from '@ever-works/cli-shared';
import { getApiService } from '../../services/api.service';
import {
    addUnattendedOptions,
    CommandRefusal,
    confirmAction,
    readCommandLine,
} from '../../utils/script-command';
import { collectOption } from './command-line-values';
import { GeneratePromptService } from './generate-prompt.service';
import { requireSuccess, watchGeneration } from './generation';
import { acceptMethod, METHOD_HELP } from './generation-method';
import {
    PROVIDER_HELP,
    readGivenGeneration,
    type GenerateOptions,
    type GivenGeneration,
} from './generation-options';
import { buildGenerationRequest } from './generation-request';
import { addWorkArgument, ensureDone, runOnWork, runStep, type WorkContext } from './open-work';
import { requireGitConnection } from './work-providers';
import { describeWork } from './works';

function requireNoGeneration({ slug, generateStatus }: Work): void {
    if (generateStatus?.status !== GenerateStatusType.GENERATING) {
        return;
    }
    let step = '';
    if (generateStatus.step) {
        step = ` Current step: ${generateStatus.step}.`;
    }
    throw new CommandRefusal(
        'operation_failed',
        `Generation already in progress.${step}\n  "works work status ${slug}" shows how far it is.`,
    );
}

async function generate(
    { work, json, print }: WorkContext,
    given: GivenGeneration,
    options: GenerateOptions,
): Promise<object | null> {
    requireNoGeneration(work);
    await requireGitConnection();

    const request = await buildGenerationRequest(work, given, options, print);
    const isAccepted = await acceptMethod(request.generation_method, options);
    if (!isAccepted) {
        return null;
    }

    if (!json) {
        new GeneratePromptService().displayGenerationSummary(request);
    }
    const question = { message: 'Proceed with generation?', default: true };
    const isConfirmed = await confirmAction(question, options);
    if (!isConfirmed) {
        return null;
    }

    const response = await runStep(
        {
            start: 'Starting generation process...',
            done: 'Generation process started!',
            failed: 'Generation failed',
        },
        () => getApiService().generateContent(work.id, request),
    );
    ensureDone(response);

    const started = {
        id: work.id,
        slug: work.slug,
        method: request.generation_method,
        pullRequest: request.update_with_pull_request,
        status: response.status,
        message: response.message ?? null,
    };
    if (!options.wait) {
        print(
            chalk.gray('\n  • Use ') +
                chalk.cyan(`works work status ${work.slug}`) +
                chalk.gray(' to check the status of your generation'),
        );
        return started;
    }

    const end = await watchGeneration(work.id, print, true);
    requireSuccess(end);
    return { ...started, ...describeWork(end.work) };
}

const command = addWorkArgument(
    new Command('generate').description('Generate data and create a repository for a Work'),
)
    .option('--prompt <text>', 'What to generate; the prompt of the last time when left out')
    .option('--prompt-file <path>', 'Read the prompt from a file')
    .option('--method <method>', METHOD_HELP)
    .option('--provider <capability=plugin>', PROVIDER_HELP, collectOption)
    .option(
        '--field <name=value>',
        'Field of the form of the pipeline. Can be repeated',
        collectOption,
    )
    .option('--pull-request', 'Update with a pull request')
    .option('--no-pull-request', 'Update without a pull request')
    .option('--wait', 'Wait for the end; exit with code 1 when the generation failed');

export const generateCommand = addUnattendedOptions(command).action(
    async (reference: string | undefined, options: GenerateOptions) => {
        const given = readCommandLine(() => readGivenGeneration(options), options);
        await runOnWork(
            { title: 'Generate Work Content', reference, options, need: 'edit' },
            (context) => generate(context, given, options),
        );
    },
);
