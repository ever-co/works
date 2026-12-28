import { Command } from 'commander';
import { getApiService } from '../../services/api.service';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { requireSuccess, watchGeneration } from './generation';
import { addWorkArgument, runOnWork, type WorkContext } from './open-work';
import { describeWork } from './works';

interface StatusOptions extends ScriptOptions {
    wait?: boolean;
}

async function showStatus(
    { work, json, print }: WorkContext,
    options: StatusOptions,
): Promise<object> {
    if (json && !options.wait) {
        const { work: current } = await getApiService().getWork(work.id);
        return describeWork(current);
    }

    const end = await watchGeneration(work.id, print, Boolean(options.wait));
    if (options.wait) {
        requireSuccess(end);
    }
    return describeWork(end.work);
}

const command = addWorkArgument(
    new Command('status').description('Check the status of a Work'),
).option('--wait', 'Exit with code 1 when the generation failed; with --json, wait for its end');

export const statusCommand = addJsonOption(command).action(
    async (reference: string | undefined, options: StatusOptions) => {
        await runOnWork({ title: 'Work Status', reference, options, need: 'read' }, (context) =>
            showStatus(context, options),
        );
    },
);
