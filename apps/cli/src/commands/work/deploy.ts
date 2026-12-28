import { Command } from 'commander';
import chalk from 'chalk';
import ora, { type Ora } from 'ora';
import inquirer from 'inquirer';
import { workRepositoryNames } from '@ever-works/cli-shared';
import {
    getApiService,
    type DeployCapabilityResponse,
    type DeploymentTeam,
    type DeployProviderInfo,
} from '../../services/api.service';
import {
    addScriptOptions,
    CommandRefusal,
    confirmAction,
    missingOption,
    requireSomeoneToConfirm,
    type Print,
    type ScriptOptions,
} from '../../utils/script-command';
import { canAsk } from '../../utils/terminal';
import { wait } from '../../utils/wait';
import { loadDeployProviders } from './deploy-providers';
import { addWorkArgument, ensureDone, runOnWork, runStep, type WorkContext } from './open-work';
import { GenerateStatusType, WorkPromptService, type Work } from './work-prompt.service';

const POLL_INTERVAL = 5000;
const MAX_UNATTENDED_WAIT = 30 * 60 * 1000;

interface DeployOptions extends ScriptOptions {
    provider?: string;
    team?: string;
}

interface DeploySetup {
    work: Work;
    capability: DeployCapabilityResponse;
    providers: DeployProviderInfo[];
}

async function loadSetup(workId: string, options: DeployOptions): Promise<DeploySetup> {
    const apiService = getApiService();
    const spinner = ora('Checking deployment status...').start();
    try {
        const [{ work }, capability, providers] = await Promise.all([
            apiService.getWork(workId),
            apiService.checkDeployCapability(workId),
            loadDeployProviders(options.provider !== undefined),
        ]);
        spinner.stop();
        return { work, capability, providers };
    } catch (error) {
        spinner.fail('Failed to check deployment status');
        throw error;
    }
}

function getProviderName(providerId: string | undefined, providers: DeployProviderInfo[]): string {
    if (!providerId) return 'Unknown';
    const provider = providers.find((p) => p.id === providerId);
    return provider?.name || providerId;
}

function idsOf(providers: DeployProviderInfo[]): string {
    return providers
        .filter((provider) => provider.enabled)
        .map((provider) => provider.id)
        .join(', ');
}

/** The provider named with `--provider`, once it is known and configured. */
function readProvider(options: DeployOptions, providers: DeployProviderInfo[]): string | undefined {
    if (options.provider === undefined) {
        return undefined;
    }
    const provider = providers.find((candidate) => candidate.id === options.provider);
    if (!provider) {
        throw new CommandRefusal(
            'invalid',
            `--provider: there is no deploy provider "${options.provider}". Use one of: ${idsOf(providers)}.`,
            { option: '--provider' },
        );
    }
    if (!provider.enabled) {
        throw new CommandRefusal(
            'operation_failed',
            `${provider.name} is not configured. Configure it in Settings > Plugins.`,
        );
    }
    return provider.id;
}

async function askForProvider(
    options: DeployOptions,
    providers: DeployProviderInfo[],
): Promise<string | null> {
    if (!canAsk(Boolean(options.json))) {
        throw missingOption(
            '--provider',
            `This Work has no deploy provider yet. Choose one with --provider: ${idsOf(providers)}.`,
        );
    }
    const choices = providers.map(({ id, name, enabled }) => ({ id, name, enabled }));
    return new WorkPromptService().promptDeployProviderSelection(choices);
}

/** Saves another deploy provider for the Work and checks again whether it can deploy. */
async function changeProvider(setup: DeploySetup, provider: string): Promise<DeploySetup> {
    const { work, providers } = setup;
    const name = getProviderName(provider, providers);
    const answer = await runStep(
        {
            start: 'Setting deploy provider...',
            done: `Deploy provider set to ${chalk.white(name)}`,
            failed: 'Failed to set deploy provider',
        },
        () => getApiService().patchWork(work.id, { deployProvider: provider }),
    );
    ensureDone(answer);

    // The answer to a change of a Work carries no repository names.
    const changed: Work = { ...answer.work, repositoryNames: work.repositoryNames };
    try {
        const capability = await getApiService().checkDeployCapability(work.id);
        return { work: changed, capability, providers };
    } catch {
        return { ...setup, work: changed };
    }
}

function describeMissingToken({ work, capability, providers }: DeploySetup): string {
    const name = getProviderName(work.deployProvider, providers);
    if (capability.isShared) {
        return `The Work owner needs to configure their ${name} token in Settings > Plugins.`;
    }
    return `Configure your ${name} token in Settings > Plugins.`;
}

/** Offers another provider when the one of the Work has no token. Null when the person says no. */
async function offerOtherProvider(
    setup: DeploySetup,
    options: DeployOptions,
    print: Print,
): Promise<DeploySetup | null> {
    const { work, capability, providers } = setup;
    const isOffered = !capability.isShared && providers.length > 0 && canAsk(Boolean(options.json));
    if (!isOffered) {
        return setup;
    }

    print(
        chalk.gray(
            `\nDeploy provider: ${chalk.white(getProviderName(work.deployProvider, providers))}`,
        ),
    );
    print(chalk.yellow(`\n⚠ ${describeMissingToken(setup)}`));
    const { switchProvider } = await inquirer.prompt([
        {
            type: 'confirm',
            name: 'switchProvider',
            message: 'Would you like to switch deploy provider?',
            default: false,
        },
    ]);
    if (!switchProvider) {
        return setup;
    }
    const provider = await askForProvider(options, providers);
    if (!provider) {
        return null;
    }
    return changeProvider(setup, provider);
}

/** A Work with a deploy provider that can deploy it, or null when the person stopped. */
async function prepareProvider(
    setup: DeploySetup,
    options: DeployOptions,
    print: Print,
): Promise<DeploySetup | null> {
    const named = readProvider(options, setup.providers);
    let ready: DeploySetup | null = setup;

    if (named && named !== setup.work.deployProvider) {
        ready = await changeProvider(setup, named);
    } else if (!setup.work.deployProvider) {
        print(chalk.yellow('\n⚠ No deployment provider is configured for this Work.'));
        if (setup.providers.length === 0) {
            throw new CommandRefusal(
                'operation_failed',
                'No deploy providers found. Configure one in Settings > Plugins.',
            );
        }
        const chosen = await askForProvider(options, setup.providers);
        if (!chosen) {
            return null;
        }
        ready = await changeProvider(setup, chosen);
    } else if (!setup.capability.canDeploy) {
        ready = await offerOtherProvider(setup, options, print);
    }

    if (ready && !ready.capability.canDeploy) {
        throw new CommandRefusal('operation_failed', describeMissingToken(ready));
    }
    return ready;
}

async function showExistingDeployment(workId: string, print: Print): Promise<void> {
    try {
        const lookup = await getApiService().lookupExistingDeployment(workId);
        if (lookup.found && lookup.website) {
            print(chalk.gray('Existing deployment:'), chalk.white(lookup.website));
        }
    } catch {
        // Swallowed — same as web
    }
}

/** The teams of the deploy provider, null when it did not tell them. */
async function loadTeams(workId: string): Promise<DeploymentTeam[] | null> {
    try {
        const answer = await getApiService().getDeployTeamsForWork(workId);
        const hasTeams = answer.status === 'success' && Array.isArray(answer.teams);
        if (hasTeams) {
            return answer.teams;
        }
    } catch {
        // Only a team named on the command line needs the list
    }
    return null;
}

function teamLabel(team: DeploymentTeam): string {
    if (!team.name) {
        return team.slug;
    }
    return `${team.name} (${team.slug})`;
}

function findTeam(slug: string, teams: DeploymentTeam[] | null): DeploymentTeam {
    if (!teams) {
        throw new CommandRefusal(
            'operation_failed',
            `The teams of the deploy provider could not be read, so "${slug}" could not be checked. Nothing was deployed.`,
        );
    }
    const team = teams.find((candidate) => candidate.slug === slug);
    if (team) {
        return team;
    }
    const known = teams.map((candidate) => candidate.slug).join(', ') || 'none';
    throw new CommandRefusal(
        'invalid',
        `--team: the deploy provider has no team "${slug}". Its teams: ${known}.`,
        { option: '--team' },
    );
}

async function chooseTeam(
    teams: DeploymentTeam[] | null,
    options: DeployOptions,
    print: Print,
): Promise<DeploymentTeam | undefined> {
    if (options.team !== undefined) {
        return findTeam(options.team, teams);
    }
    if (!teams || teams.length === 0) {
        return undefined;
    }
    if (!canAsk(Boolean(options.json))) {
        if (teams.length === 1) {
            return teams[0];
        }
        const slugs = teams.map((team) => team.slug).join(', ');
        throw missingOption('--team', `Choose the team to deploy to with --team: ${slugs}.`);
    }

    print('');
    const { selectedTeamScope } = await inquirer.prompt([
        {
            type: 'list',
            name: 'selectedTeamScope',
            message: 'Select the team to deploy to:',
            choices: teams.map((team) => ({ name: teamLabel(team), value: team.slug })),
            loop: false,
        },
    ]);
    const team = findTeam(selectedTeamScope, teams);
    print(chalk.green(`\n✓ Selected deployment team: ${teamLabel(team)}`));
    return team;
}

async function requestDeployment(work: Work, team: DeploymentTeam | undefined, print: Print) {
    try {
        const response = await runStep(
            {
                start: 'Deploying website...',
                done: 'Deployment request accepted!',
                failed: 'Deployment failed to start',
            },
            () => getApiService().deployWebsite(work.id, { teamScope: team?.slug }),
        );
        const isTokenMissing =
            response.status === 'error' && response.message?.toLowerCase().includes('token');
        if (isTokenMissing) {
            print(
                chalk.gray('Hint: ensure your deployment token is configured in Plugin Settings.'),
            );
        }
        ensureDone(response);
        return response;
    } catch (error) {
        if (error.response?.status === 400) {
            print(chalk.yellow('\n⚠ Deployment failed. Please verify your setup and try again.'));
        }
        throw error;
    }
}

function isDeploying(work: Work): boolean {
    const hasDeploymentState = ['INITIALIZING', 'QUEUED', 'BUILDING'].includes(
        work.deploymentState as string,
    );

    const hasStartedAt =
        work.deploymentStartedAt &&
        new Date(work.deploymentStartedAt) > new Date(Date.now() - 10 * 60 * 1000); // 10 minutes ago

    return Boolean(hasDeploymentState && hasStartedAt);
}

function waitingText(work: Work): string {
    if (isDeploying(work)) {
        return `Deployment state: ${work.deploymentState}`;
    }
    switch (work.deploymentState) {
        case 'QUEUED':
            return 'Deployment queued...';
        case 'BUILDING':
            return 'Deployment in progress...';
        default:
            return 'Waiting for the deployment...';
    }
}

/** Waits for the end of the deployment. Without a person who can stop it, at most 30 minutes. */
async function followDeployment(work: Work, spinner: Ora, isUnattended: boolean): Promise<Work> {
    const STOP_STATES = ['READY', 'ERROR', 'CANCELED', 'TIMEOUT'];
    const startedAt = Date.now();
    while (true) {
        const { work: current } = await getApiService().getWork(work.id);
        const hasEnded =
            !isDeploying(current) && STOP_STATES.includes(current.deploymentState as string);
        if (hasEnded) {
            return current;
        }
        const hasWaitedTooLong = isUnattended && Date.now() - startedAt > MAX_UNATTENDED_WAIT;
        if (hasWaitedTooLong) {
            throw new CommandRefusal(
                'timeout',
                'The deployment was still running after 30 minutes. "works work status" shows how it ends.',
                { deploymentState: current.deploymentState ?? null },
            );
        }
        spinner.text = waitingText(current);
        await wait(POLL_INTERVAL);
    }
}

const FAILED_ENDS = {
    ERROR: { label: 'Deployment failed', code: 'operation_failed' },
    CANCELED: { label: 'Deployment cancelled', code: 'operation_failed' },
    TIMEOUT: { label: 'Deployment timed out', code: 'timeout' },
} as const;

function failedEndOf(work: Work) {
    return FAILED_ENDS[work.deploymentState as keyof typeof FAILED_ENDS];
}

/** The Work as it is after the deployment. Stops the command when the website is not online. */
async function waitForDeployment(work: Work, options: DeployOptions, print: Print): Promise<Work> {
    const spinner = ora('Waiting for the deployment...').start();
    let deployed: Work;
    try {
        deployed = await followDeployment(work, spinner, !canAsk(Boolean(options.json)));
    } catch (error) {
        spinner.fail('Lost sight of the deployment');
        throw error;
    }

    const website = deployed.website || work.website;
    const failure = failedEndOf(deployed);
    if (failure) {
        spinner.fail(failure.label);
        print(chalk.blue('\nWebsite URL:'), chalk.white(website || 'N/A'));
        const reason = deployed.generateStatus?.error || `${failure.label}.`;
        const details = { deploymentState: deployed.deploymentState, website: website ?? null };
        throw new CommandRefusal(failure.code, reason, details);
    }
    spinner.succeed('Deployment completed successfully');
    print(chalk.blue('\nWebsite URL:'), chalk.white(website || 'N/A'));
    return { ...deployed, website };
}

async function deployWork(
    { work: selected, print }: WorkContext,
    options: DeployOptions,
): Promise<object | null> {
    requireSomeoneToConfirm(options);
    const setup = await loadSetup(selected.id, options);
    if (setup.work.generateStatus?.status !== GenerateStatusType.GENERATED) {
        throw new CommandRefusal(
            'operation_failed',
            "Work content must be generated before deploying.\n  Use 'work generate' first.",
        );
    }

    const ready = await prepareProvider(setup, options, print);
    if (!ready) {
        return null;
    }
    const { work, providers } = ready;
    const providerName = getProviderName(work.deployProvider, providers);
    print(chalk.gray(`\nDeploy provider: ${chalk.white(providerName)}`));
    await showExistingDeployment(work.id, print);
    const team = await chooseTeam(await loadTeams(work.id), options, print);

    print('');
    print(chalk.gray('This will:'));
    print(chalk.gray('  • Trigger the deployment workflow'));
    print(chalk.gray('  • Deploy the website'));
    const { website: repository } = workRepositoryNames(work);
    if (repository) {
        print(chalk.gray('\nSource repository:'), chalk.white(repository));
    }

    const question = { message: 'Proceed with deployment?', default: true };
    const isConfirmed = await confirmAction(question, options);
    if (!isConfirmed) {
        return null;
    }

    const response = await requestDeployment(work, team, print);
    if (response.deploymentId) {
        print(chalk.gray('Deployment ID:'), chalk.white(response.deploymentId));
    }
    if (response.repository) {
        print(chalk.gray('Repository:'), chalk.white(response.repository));
    }
    if (team) {
        print(chalk.gray('Deployment team:'), chalk.white(team.name || team.slug));
    }

    const deployed = await waitForDeployment(work, options, print);
    return {
        id: work.id,
        slug: work.slug,
        deploymentId: response.deploymentId ?? null,
        deployProvider: work.deployProvider ?? null,
        team: team?.slug ?? null,
        repository: response.repository ?? repository,
        deploymentState: deployed.deploymentState ?? null,
        website: deployed.website ?? null,
    };
}

const command = addWorkArgument(new Command('deploy').description('Deploy the website for a Work'))
    .option('--provider <id>', 'Deploy provider to use; the Work keeps it')
    .option('--team <slug>', 'Team of the deploy provider to deploy to');

export const deployCommand = addScriptOptions(command).action(
    async (reference: string | undefined, options: DeployOptions) => {
        await runOnWork({ title: 'Deploy Website', reference, options, need: 'edit' }, (context) =>
            deployWork(context, options),
        );
    },
);
