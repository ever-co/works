import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import { PatientReader } from '../../services/patient-read';
import { webAddress } from '../../services/web-address';
import { plainText } from '../../utils/plain-text';
import { refusedStatus, runPlatformCommand, toRefusal } from '../../utils/platform-command';
import {
    addScriptOptions,
    CommandRefusal,
    confirmAction,
    requireSomeoneToConfirm,
    type ScriptOptions,
} from '../../utils/script-command';
import { readTimeout } from '../agent/run-output';
import { fleetRequest } from '../fleet/fleet-client';
import { followGeneration } from '../work/generation';
import { requireSuccess } from '../work/generation';
import { describePlan, planBuild, type BuildPlan } from './build-plan';
import { loadIdea, type Idea } from './ideas';

interface BuildOptions extends ScriptOptions {
    kind?: string;
    into?: string;
    wait?: boolean;
    timeout?: string;
}

interface BuiltIdea {
    idea: Idea;
    /** The new or the improved Work, as soon as there is one. */
    workId: string | null;
    url: string;
    isFinished: boolean;
}

/** Missing credits are solved under Billing, everything else on the page of the Idea. */
async function describeWayOut(error: unknown, ideaId: string): Promise<string> {
    if (refusedStatus(error) === 402) {
        return `Add credits at ${await webAddress('/settings/billing')}`;
    }
    return `See the Idea at ${await webAddress(`/ideas/${ideaId}`)}`;
}

async function startBuild({ idea, kind, target, plugins }: BuildPlan): Promise<Idea> {
    const pluginIds = plugins.map(({ pluginId }) => pluginId);
    let action = 'build';
    let body: Record<string, unknown> = { kind, pluginIds, targetWorkId: null };
    if (target) {
        action = 'improve';
        body = { targetWorkId: target.id, pluginIds };
    }
    try {
        const { proposal } = await fleetRequest<{ proposal: Idea }>({
            method: 'POST',
            path: `/me/work-proposals/${idea.id}/${action}`,
            body,
        });
        return proposal;
    } catch (error) {
        if (refusedStatus(error) === null) throw error;
        throw toRefusal(error, await describeWayOut(error, idea.id));
    }
}

async function refuseUnbuilt(idea: Idea): Promise<never> {
    let hint = `The build ended without a Work. The Idea is ${idea.status}.`;
    if (idea.status === 'failed') {
        hint = idea.failureMessage || 'The build failed.';
    }
    const refusal = new CommandRefusal('operation_failed', hint, { idea });
    throw toRefusal(refusal, `See the Idea at ${await webAddress(`/ideas/${idea.id}`)}`);
}

/** Reads the Idea until it became a Work. Ctrl+C stops the watching, never the build. */
async function waitForWork(ideaId: string, timeoutMs: number | null): Promise<Idea> {
    const spinner = ora('Waiting for the build... Ctrl+C stops watching, not the build.').start();
    const reader = new PatientReader(
        () => loadIdea(ideaId),
        timeoutMs,
        'The build has not ended yet. It goes on without this command.',
        { ideaId },
    );
    try {
        while (true) {
            const idea = await reader.next();
            if (idea?.status === 'accepted') {
                return idea;
            }
            const isGoingOn = !idea || idea.status === 'queued' || idea.status === 'building';
            if (!isGoingOn) {
                return refuseUnbuilt(idea);
            }
            if (idea) spinner.text = `The Idea is ${idea.status}. Ctrl+C stops watching.`;
            await reader.pause();
        }
    } finally {
        spinner.stop();
    }
}

async function waitForImprovement(workId: string): Promise<void> {
    const spinner = ora('Waiting for the Work... Ctrl+C stops watching, not the build.').start();
    try {
        const end = await followGeneration(workId, spinner);
        requireSuccess(end);
    } finally {
        spinner.stop();
    }
}

async function addressOf(ideaId: string, workId: string | null | undefined): Promise<string> {
    if (workId) {
        return webAddress(`/works/${workId}`);
    }
    return webAddress(`/ideas/${ideaId}`);
}

async function finishBuild(
    plan: BuildPlan,
    started: Idea,
    options: BuildOptions,
): Promise<BuiltIdea> {
    let idea = started;
    const isFinished = Boolean(options.wait);
    if (options.wait && plan.target) {
        await waitForImprovement(plan.target.id);
    }
    if (options.wait && !plan.target) {
        idea = await waitForWork(started.id, readTimeout(options.timeout));
    }
    const workId = plan.target?.id ?? idea.acceptedWorkId ?? null;
    return { idea, workId, url: await addressOf(idea.id, workId), isFinished };
}

async function buildIdea(id: string, options: BuildOptions): Promise<BuiltIdea | null> {
    readTimeout(options.timeout);
    requireSomeoneToConfirm(options);
    const idea = await loadIdea(id);
    const plan = await planBuild(idea, options);
    if (plan.target && options.timeout !== undefined) {
        throw new CommandRefusal(
            'invalid',
            '--timeout is for a new Work. An improvement is followed for 30 minutes at most.',
            { option: '--timeout' },
        );
    }
    if (!options.json) {
        const lines = await describePlan(plan);
        console.log(lines.join('\n'));
    }
    const isWanted = await confirmAction({ message: 'Build it?', default: true }, options);
    if (!isWanted) {
        return null;
    }
    const started = await startBuild(plan);
    return finishBuild(plan, started, options);
}

function printBuilt(built: BuiltIdea | null): void {
    if (!built) {
        console.log(chalk.yellow('Nothing was started.'));
        return;
    }
    let result = 'The build is started.';
    if (built.isFinished) {
        result = 'The Work is ready.';
    }
    console.log(chalk.green(`✓ ${result}`));
    console.log(plainText(built.url));
}

const command = new Command('build')
    .description('Build an Idea: it shows what it will do and asks once')
    .argument('<idea>', 'Its id')
    .option('--kind <kind>', 'The kind of the new Work (default: the one suggested for the Idea)')
    .option('--into <work>', 'Improve this Work instead: its short name or id')
    .option('--wait', 'Wait until the Work is ready; exit code 1 when it failed')
    .option('--timeout <minutes>', 'With --wait: stop waiting after this time (exit code 124)');

export const buildCommand = addScriptOptions(command).action(
    async (id: string, options: BuildOptions) => {
        await runPlatformCommand(options, () => buildIdea(id, options), printBuilt);
    },
);
