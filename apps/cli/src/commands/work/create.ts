import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import {
    slugify,
    validateSlug,
    validateWorkDescription,
    validateWorkName,
    type Work,
    type WorkInputData,
} from '@ever-works/cli-shared';
import {
    getApiService,
    CreateWorkDto,
    GitProviderConnectionInfo,
} from '../../services/api.service';
import { chooseOrganization } from '../../services/organization-scope';
import { WEB_URL } from '../../utils/constants';
import {
    addUnattendedOptions,
    asksNothing,
    checkOption,
    CommandRefusal,
    failCommand,
    printer,
    printJson,
    readCommandLine,
    refuseProblems,
    type OptionProblem,
    type Print,
    type ScriptOptions,
} from '../../utils/script-command';
import { requireSignIn } from './open-work';
import { idsOf } from './providers';
import { WorkPromptService } from './work-prompt.service';
import {
    chooseDeployProvider,
    chooseGitProvider,
    connectedOnly,
    loadProviders,
    type GitProviderState,
    type WorkProviders,
} from './work-providers';
import { describeWork } from './works';

interface CreateOptions extends ScriptOptions {
    name?: string;
    slug?: string;
    description?: string;
    gitProvider?: string;
    deployProvider?: string;
    owner?: string;
}

/**
 * Reconcile owner/organization fields against the git connection info.
 * Ported from web: apps/web/src/app/actions/dashboard/works.ts
 */
function checkOrganization(
    connectionInfo: GitProviderConnectionInfo | null,
    data: { owner?: string; organization?: boolean },
): { organization: boolean; owner: string | undefined } {
    if (!connectionInfo?.connected) {
        return {
            organization: data.organization || false,
            owner: data.owner || undefined,
        };
    }

    const username = connectionInfo.username;

    if (!data.organization) {
        return { organization: false, owner: username || undefined };
    }

    const owner = data.owner?.trim();

    if (owner && username && owner !== username) {
        return { organization: true, owner: owner || undefined };
    }

    return { organization: false, owner: username || undefined };
}

function readGiven(options: CreateOptions): Partial<WorkInputData> {
    const given = {
        name: options.name?.trim(),
        slug: options.slug?.trim(),
        description: options.description?.trim(),
        owner: options.owner?.trim(),
    };
    refuseProblems([
        ...checkOption('--name', given.name, validateWorkName),
        ...checkOption('--slug', given.slug, validateSlug),
        ...checkOption('--description', given.description, validateWorkDescription),
    ]);
    return given;
}

/** What nobody will be asked for and the command cannot make up. */
function findMissing(
    given: Partial<WorkInputData>,
    gitProvider: GitProviderState | null,
    providers: WorkProviders,
): OptionProblem[] {
    const missing: OptionProblem[] = [];
    if (given.name === undefined) {
        missing.push({ option: '--name', message: 'Give the Work a name' });
    }
    if (given.name !== undefined && given.slug === undefined) {
        const problems = checkOption('--slug', slugify(given.name), validateSlug);
        const isUnusable = problems.length > 0;
        if (isUnusable) {
            const message = 'The name cannot be turned into a short name. Choose one yourself';
            missing.push({ option: '--slug', message });
        }
    }
    if (given.description === undefined) {
        missing.push({ option: '--description', message: 'Describe the Work' });
    }
    if (!gitProvider) {
        const ids = idsOf(connectedOnly(providers.git));
        const message = `Several git providers are connected. Choose one of: ${ids}`;
        missing.push({ option: '--git-provider', message });
    }
    return missing;
}

/** The organizations of the connected account, or null when the provider did not tell. */
async function loadOrganizations(gitProvider: GitProviderState): Promise<string[] | null> {
    try {
        const answer = await getApiService().getGitProviderOrganizations(gitProvider.id);
        if (!answer.success) {
            return null;
        }
        return (answer.organizations ?? []).map((organization) => organization.login);
    } catch {
        return null;
    }
}

/** The owner named on the command line; empty for the account itself, like in the question. */
function readOwner(
    owner: string,
    gitProvider: GitProviderState,
    organizations: string[] | null,
): string {
    const wanted = owner.toLowerCase();
    if (wanted === gitProvider.username?.toLowerCase()) {
        return '';
    }
    if (!organizations) {
        return owner;
    }
    const match = organizations.find((organization) => organization.toLowerCase() === wanted);
    if (match) {
        return match;
    }
    const known = [gitProvider.username, ...organizations].filter(Boolean).join(', ');
    throw new CommandRefusal(
        'invalid',
        `--owner: your ${gitProvider.name} account has no organization "${owner}". Use one of: ${known}.`,
        { option: '--owner' },
    );
}

async function readWork(
    given: Partial<WorkInputData>,
    gitProvider: GitProviderState,
    options: CreateOptions,
): Promise<WorkInputData> {
    const organizations = await loadOrganizations(gitProvider);
    let owner = given.owner;
    if (owner !== undefined) {
        owner = readOwner(owner, gitProvider, organizations);
    }

    if (asksNothing(options)) {
        const name = given.name!;
        const slug = given.slug ?? slugify(name);
        return { name, slug, description: given.description!, owner };
    }

    const owners: { name: string; value: string | null }[] = [
        { name: 'Personal Account', value: null },
        ...(organizations ?? []).map((login) => ({ name: login, value: login })),
    ];
    return new WorkPromptService().promptWorkCreation(undefined, owners, { ...given, owner });
}

function isTaken(error: any): boolean {
    return error.response?.status === 409 || Boolean(error.message?.includes('already exists'));
}

/** Another short name for the Work, or null when the person stops. */
async function chooseOtherSlug(
    taken: string,
    suggested: string,
    options: CreateOptions,
): Promise<string | null> {
    if (asksNothing(options)) {
        throw new CommandRefusal(
            'operation_failed',
            `The short name "${taken}" is already taken. Choose another one with --slug, for example "${suggested}".`,
            { option: '--slug', suggested },
        );
    }
    const prompts = new WorkPromptService();
    const resolution = await prompts.promptSlugConflictResolution(taken, suggested);
    if (resolution.action === 'cancel') {
        return null;
    }
    const slug = resolution.finalSlug ?? suggested;
    console.log(chalk.green(`Using slug: "${slug}"`));
    return slug;
}

/** Creates the Work under a free short name. Null when the person stops at a taken one. */
async function createWithFreeSlug(
    data: CreateWorkDto,
    options: CreateOptions,
): Promise<Work | null> {
    const prompts = new WorkPromptService();
    let slug = data.slug;
    let increment = 1;

    while (true) {
        const spinner = ora(`Creating Work "${slug}"...`).start();
        try {
            const { work } = await getApiService().createWork({ ...data, slug });
            spinner.succeed('Work created successfully');
            return work;
        } catch (error) {
            spinner.stop();
            if (!isTaken(error)) {
                throw error;
            }
        }

        const suggested = prompts.generateIncrementedSlug(data.slug, increment);
        const other = await chooseOtherSlug(slug, suggested, options);
        if (!other) {
            return null;
        }
        if (other === suggested) {
            increment += 1;
        } else {
            increment = 1;
        }
        slug = other;
    }
}

/** Where the Work opens in the web application. */
function addressOf(work: Work, organization: string | null): string {
    if (organization) {
        return `${WEB_URL}/org/${organization}/works/${work.id}`;
    }
    return `${WEB_URL}/works/${work.id}`;
}

function printWork(work: Work, address: string, organization: string | null, print: Print): void {
    print(chalk.green('\nWork created successfully!'));
    print(chalk.gray('Work details:'));
    print(chalk.white(`  Name: ${work.name}`));
    print(chalk.white(`  Slug: ${work.slug}`));
    print(chalk.white(`  Owner: ${work.owner}`));
    print(chalk.white(`  Description: ${work.description}`));
    if (organization) {
        print(chalk.white(`  Organization: ${organization}`));
    }
    print(chalk.white(`  Address: ${address}`));

    print(chalk.cyan('\nNext Steps:'));
    print(
        chalk.gray('  Use ') +
            chalk.cyan(`work generate ${work.slug}`) +
            chalk.gray(' to generate content for your Work.'),
    );
    print(chalk.gray('  Start adding content to your new Work'));
}

async function createWork(
    given: Partial<WorkInputData>,
    options: CreateOptions,
    print: Print,
): Promise<object | null> {
    const credentials = await requireSignIn(Boolean(options.json));
    const providers = await loadProviders(options);
    const gitProvider = await chooseGitProvider(providers.git, options);
    if (asksNothing(options)) {
        refuseProblems(findMissing(given, gitProvider, providers));
    }

    const deployProvider = await chooseDeployProvider(providers.deploy, options);
    const input = await readWork(given, gitProvider!, options);
    const { organization, owner } = checkOrganization(gitProvider!.connectionInfo, {
        owner: input.owner,
        organization: Boolean(input.owner),
    });

    const data: CreateWorkDto = {
        slug: input.slug,
        name: input.name,
        description: input.description,
        owner,
        organization,
        gitProvider: gitProvider!.id,
        deployProvider,
    };
    const work = await createWithFreeSlug(data, options);
    if (!work) {
        return null;
    }

    const workspace = chooseOrganization(credentials.organization).slug;
    const address = addressOf(work, workspace);
    printWork(work, address, workspace, print);
    return { ...describeWork(work), address, organization: workspace };
}

const command = new Command('create')
    .description('Create a new Work')
    .option('--name <name>', 'Display name of the Work')
    .option('--slug <slug>', 'Short name, made from the name when nobody is asked for it')
    .option('--description <text>', 'What the Work is about')
    .option('--git-provider <id>', 'Where its repositories go; the connected one when there is one')
    .option('--deploy-provider <id>', 'Where its website goes; the usual one of your account')
    .option('--owner <login>', 'Your account or an organization at the git provider');

export const createCommand = addUnattendedOptions(command).action(
    async (options: CreateOptions) => {
        const given = readCommandLine(() => readGiven(options), options);
        const json = Boolean(options.json);
        const print = printer(json);
        try {
            print(chalk.cyan.bold('\nCreate New Work\n'));
            const created = await createWork(given, options, print);
            if (!created) {
                print(chalk.yellow('\nWork creation cancelled.'));
                return;
            }
            if (json) {
                printJson(created);
            }
        } catch (error) {
            if (error.response?.status === 400) {
                print(
                    chalk.yellow(
                        '\nInvalid input. Please ensure all required fields are correctly filled.',
                    ),
                );
            }
            failCommand(error, json);
        }
    },
);
