import { Command } from 'commander';
import { webAddress } from '../../services/web-address';
import { runPlatformCommand } from '../../utils/platform-command';
import { addJsonOption, type ScriptOptions } from '../../utils/script-command';
import { resolveTaskId } from './tasks';

async function findAddress(reference: string): Promise<{ id: string; url: string }> {
    const id = await resolveTaskId(reference);
    return { id, url: await webAddress(`/tasks/${id}`) };
}

const command = new Command('open')
    .description('Print the address of a Task in the web app')
    .argument('<task>', 'Its number, like T-12, or its id');

export const openCommand = addJsonOption(command).action(
    async (reference: string, options: ScriptOptions) => {
        await runPlatformCommand(
            options,
            () => findAddress(reference),
            ({ url }) => console.log(url),
        );
    },
);
