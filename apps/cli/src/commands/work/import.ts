import chalk from 'chalk';
import { Command } from 'commander';
import inquirer from 'inquirer';
import ora from 'ora';
import { validateWorkName } from '@ever-works/cli-shared';
import {
    getApiService,
    type AnalyzeRepositoryResponseDto,
    type ImportWorkResponse,
} from '../../services/api.service';
import { chooseOrganization } from '../../services/organization-scope';
import {
    addUnattendedOptions,
    checkOption,
    CommandRefusal,
    confirmAction,
    failCommand,
    missingOption,
    printer,
    printJson,
    readCommandLine,
    refuseProblems,
    requireSomeoneToConfirm,
    type OptionProblem,
    type Print,
    type ScriptOptions,
} from '../../utils/script-command';
import { planCopy, planLink, suggestName, type ImportPlan } from './import-plan';
import { ensureDone, requireSignIn, runStep } from './open-work';
import { idsOf } from './providers';
import {
    chooseGitProvider,
    connectedOnly,
    loadProviders,
    type GitProviderState,
} from './work-providers';
import { addressOf } from './works';

interface ImportOptions extends ScriptOptions {
    name?: string;
    link?: boolean;
    owner?: string;
    gitProvider?: string;
}

function checkOwner({ link, owner }: ImportOptions): OptionProblem[] {
    const isIgnored = Boolean(link) && owner !== undefined;
    if (!isIgnored) {
        return [];
    }
    const message = 'A linked repository stays with its owner. Leave out --owner or --link';
    return [{ option: '--owner', message }];
}

function readGiven(options: ImportOptions): ImportOptions {
    const given = {
        ...options,
        name: options.name?.trim(),
        owner: options.owner?.trim(),
    };
    refuseProblems([...checkOption('--name', given.name, validateWorkName), ...checkOwner(given)]);
    requireSomeoneToConfirm(options);
    return given;
}

/** Asks only when several Git accounts could hold the repositories. */
async function pickGitProvider(options: ImportOptions): Promise<GitProviderState> {
    const { git } = await loadProviders(options);
    const usable = connectedOnly(git);
    const isOnlyChoice = usable.length === 1 && options.gitProvider === undefined;
    if (isOnlyChoice) {
        return usable[0];
    }
    const picked = await chooseGitProvider(git, options);
    if (!picked) {
        const ids = idsOf(usable);
        throw missingOption(
            '--git-provider',
            `--git-provider: Several git providers are connected. Choose one of: ${ids}`,
        );
    }
    return picked;
}

async function analyze(
    sourceUrl: string,
    gitProvider: GitProviderState,
): Promise<AnalyzeRepositoryResponseDto> {
    const spinner = ora('Reading the repository...').start();
    try {
        const analysis = await getApiService().analyzeRepository({
            sourceUrl,
            gitProvider: gitProvider.id,
        });
        if (analysis.error) {
            throw new CommandRefusal('operation_failed', analysis.error);
        }
        spinner.succeed('Repository read');
        return analysis;
    } catch (error) {
        spinner.fail('Failed to read the repository');
        throw error;
    }
}

function printPlan(plan: ImportPlan, print: Print): void {
    print(chalk.cyan('\nFound:'));
    plan.findings.forEach(({ label, value }) => {
        print(chalk.gray(`  ${label}: `) + chalk.white(value));
    });
    print(chalk.white(`\n${plan.effect}\n`));
}

async function chooseName(suggested: string, options: ImportOptions): Promise<string> {
    if (options.name !== undefined) {
        return options.name;
    }
    if (!options.yes) {
        const question = {
            type: 'input',
            name: 'name',
            message: 'Name of the Work:',
            default: suggested,
            validate: (text: string) => validateWorkName(text.trim()),
        };
        const { name } = await inquirer.prompt([question]);
        return name.trim();
    }
    const isUsable = validateWorkName(suggested) === true;
    if (!isUsable) {
        throw missingOption('--name', '--name: Give the Work a name');
    }
    return suggested;
}

const LABELS = {
    copy: {
        start: 'Starting the import...',
        done: 'Import started',
        failed: 'Failed to import the repository',
    },
    link: {
        start: 'Linking the repository...',
        done: 'Repository linked',
        failed: 'Failed to link the repository',
    },
};

interface ImportedWork {
    id: string;
    name: string;
    sourceType: string;
    status: 'importing' | 'linked';
    address: string;
    organization: string | null;
}

function refuseTakenName(name: string, { status, message }: ImportWorkResponse): void {
    const isTaken = status === 'error' && message.includes('already exists');
    if (!isTaken) {
        return;
    }
    throw new CommandRefusal(
        'operation_failed',
        `You already have a Work like "${name}". Choose another name with --name.`,
        { option: '--name' },
    );
}

async function sendImport(
    name: string,
    plan: ImportPlan,
    gitProvider: GitProviderState,
): Promise<string> {
    const isLink = plan.sourceType === 'link_existing';
    let labels = LABELS.copy;
    if (isLink) {
        labels = LABELS.link;
    }
    const answer = await runStep(labels, () =>
        getApiService().importWork({
            sourceUrl: plan.sourceUrl,
            sourceType: plan.sourceType,
            name,
            owner: plan.owner,
            organization: plan.organization,
            gitProvider: gitProvider.id,
            // Left out, the API starts a weekly run on a list, which spends AI credits.
            sync: false,
        }),
    );
    refuseTakenName(name, answer);
    ensureDone(answer);
    if (!answer.workId) {
        throw new CommandRefusal('operation_failed', 'The API did not return the new Work.');
    }
    return answer.workId;
}

function printWork(work: ImportedWork, print: Print): void {
    print(chalk.gray('\nWork details:'));
    print(chalk.white(`  Name: ${work.name}`));
    print(chalk.white(`  Id: ${work.id}`));
    if (work.organization) {
        print(chalk.white(`  Organization: ${work.organization}`));
    }
    print(chalk.white(`  Address: ${work.address}`));
    if (work.status === 'importing') {
        print(
            chalk.gray('\nThe import goes on in the background. Follow it with ') +
                chalk.cyan(`works work status ${work.id}`),
        );
    }
}

/** The new Work, or null when the person stops at the question. */
async function importRepository(
    sourceUrl: string,
    options: ImportOptions,
    print: Print,
): Promise<ImportedWork | null> {
    const credentials = await requireSignIn(Boolean(options.json));
    const gitProvider = await pickGitProvider(options);
    const analysis = await analyze(sourceUrl, gitProvider);

    let makePlan = planCopy;
    if (options.link) {
        makePlan = planLink;
    }
    const plan = await makePlan({
        analysis,
        gitProvider,
        owner: options.owner,
        isUnattended: Boolean(options.yes),
    });
    printPlan(plan, print);

    const name = await chooseName(suggestName(analysis), options);
    const question = { message: `Import it as "${name}"?`, default: plan.isRecognised };
    const isConfirmed = await confirmAction(question, options);
    if (!isConfirmed) {
        return null;
    }

    const id = await sendImport(name, plan, gitProvider);
    let status: ImportedWork['status'] = 'importing';
    if (options.link) {
        status = 'linked';
    }
    const organization = chooseOrganization(credentials.organization).slug;
    const address = addressOf(id, organization);
    const work = { id, name, sourceType: plan.sourceType, status, address, organization };
    printWork(work, print);
    return work;
}

const command = new Command('import')
    .description('Make a Work from a repository you already have')
    .argument(
        '<repository>',
        'Address of the repository, for example https://github.com/acme/tools',
    )
    .option('--name <name>', 'Display name of the Work, made from the repository otherwise')
    .option('--link', 'Use the data repository as it is instead of copying it')
    .option('--owner <login>', 'Your account or an organization that gets the new repositories')
    .option('--git-provider <id>', 'Where the repository is; the connected one when there is one');

export const importCommand = addUnattendedOptions(command).action(
    async (sourceUrl: string, options: ImportOptions) => {
        const given = readCommandLine(() => readGiven(options), options);
        const json = Boolean(options.json);
        const print = printer(json);
        try {
            print(chalk.cyan.bold('\nImport a repository\n'));
            const work = await importRepository(sourceUrl.trim(), given, print);
            if (!work) {
                print(chalk.yellow('\nImport cancelled. Nothing was created.'));
                return;
            }
            if (json) {
                printJson(work);
            }
        } catch (error) {
            failCommand(error, json);
        }
    },
);
