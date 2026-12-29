import { getApiService } from '../../../services/api.service';
import { CommandRefusal } from '../../../utils/script-command';

/** The API could not open the repository, so what it answered about the Work says nothing. */
export function unreadableRepository(unknown: 'items' | 'settings'): CommandRefusal {
    return new CommandRefusal(
        'operation_failed',
        `The repository of this Work could not be read, so its ${unknown} are not known. ` +
            'Check the Git connection of its owner.',
    );
}

const SWITCHES = { export: 'export_enabled', import: 'import_enabled' } as const;

/**
 * Both are off in a new Work, so the refusal says where to switch them on. An older API answers
 * "off" for a repository it cannot read as well. The settings of the Work tell the two apart: they say
 * that they could not be read, or are the ones of the last time, with the switch on.
 */
export async function refuseSwitchedOff(
    action: keyof typeof SWITCHES,
    workId: string,
): Promise<never> {
    const { config, unavailable } = await getApiService().readWorkConfig(workId);
    const isSwitchedOn = config?.settings?.[SWITCHES[action]] === true;
    if (unavailable || isSwitchedOn) {
        throw unreadableRepository('settings');
    }
    throw new CommandRefusal(
        'operation_failed',
        `The item ${action} of this Work is switched off. ` +
            `Open the Work in the app, go to Settings, then "Item Import & Export", ` +
            `and switch on "Enable item ${action}".`,
    );
}
