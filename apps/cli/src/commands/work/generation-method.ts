import chalk from 'chalk';
import { GenerationMethod } from '../../services/api.service';
import { CommandRefusal, confirmAction, type ScriptOptions } from '../../utils/script-command';

export const METHODS = [
    { name: 'Create/Update (incremental)', value: GenerationMethod.CREATE_UPDATE },
    { name: 'Recreate (full rebuild)', value: GenerationMethod.RECREATE },
];
const METHOD_NAMES = METHODS.map((method) => method.value).join(' or ');

export const METHOD_HELP = `Generation method: ${METHOD_NAMES} (deletes the existing items)`;

export function readMethod(value: string | undefined): GenerationMethod | undefined {
    if (value === undefined) {
        return undefined;
    }
    const method = METHODS.find((candidate) => candidate.value === value);
    if (!method) {
        throw new CommandRefusal('invalid', `--method must be ${METHOD_NAMES}.`, {
            option: '--method',
        });
    }
    return method.value;
}

/** Recreate deletes the items there are, so it is asked for on its own. */
export async function acceptMethod(
    method: GenerationMethod | undefined,
    options: ScriptOptions,
): Promise<boolean> {
    if (method !== GenerationMethod.RECREATE) {
        return true;
    }
    const message = chalk.yellow(
        'Recreate will delete existing items and regenerate from scratch. This cannot be undone. Continue?',
    );
    return confirmAction({ message, default: false }, options);
}
