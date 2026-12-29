import { Command } from 'commander';
import chalk from 'chalk';
import { webAddress } from '../../services/web-address';
import { runPlatformCommand, toRefusal } from '../../utils/platform-command';
import { addJsonOption, CommandRefusal, type ScriptOptions } from '../../utils/script-command';
import { changeMission } from './missions';

interface MissionRun {
    missionId: string;
    status: string;
    ideasCreated?: number;
    ideasQueued?: number;
    tasksFiled?: number;
    /** A code or a sentence of the platform that says why. */
    message?: string;
}

/** Why a run ended without anything new. Every other status brought or started something. */
const NOTHING_CAME: Record<string, string> = {
    failed: 'The run failed.',
    'cap-hit': 'This Mission has as many open Ideas as it may have. Build or dismiss some first.',
    'no-ideas': 'The run found no new Idea.',
    'no-tasks': 'The run filed no Task.',
    'cron-no-match': 'This Mission is not due.',
    'noop-placeholder': 'This installation cannot run Missions.',
};

async function runMission(id: string): Promise<MissionRun> {
    const run = await changeMission<MissionRun>(id, 'run-now');
    const reason = NOTHING_CAME[run.status];
    if (!reason) {
        return run;
    }
    let hint = reason;
    if (run.message) {
        hint = `${reason} (${run.message})`;
    }
    const refusal = new CommandRefusal('operation_failed', hint, { ...run });
    throw toRefusal(refusal, `See the Mission at ${await webAddress(`/missions/${id}`)}`);
}

function printRun(run: MissionRun): void {
    console.log(chalk.green('✓ The Mission ran.'));
    const counts: [string, number | undefined][] = [
        ['New Ideas', run.ideasCreated],
        ['Ideas now being built', run.ideasQueued],
        ['New Tasks', run.tasksFiled],
    ];
    for (const [name, count] of counts) {
        if (count) console.log(`${name}: ${count}`);
    }
    if (run.ideasCreated) {
        console.log(chalk.gray(`See them with: works idea list --mission ${run.missionId}`));
    }
}

const command = new Command('run')
    .description('Run a Mission now, whatever its schedule says')
    .argument('<mission>', 'Its id');

export const runCommand = addJsonOption(command).action(
    async (id: string, options: ScriptOptions) => {
        await runPlatformCommand(options, () => runMission(id), printRun);
    },
);
