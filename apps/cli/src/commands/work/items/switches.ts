import { CommandRefusal } from '../../../utils/script-command';

/** Both are off in a new Work, so the refusal says where to switch them on. */
export function refuseSwitchedOff(action: 'export' | 'import'): never {
    throw new CommandRefusal(
        'operation_failed',
        `The item ${action} of this Work is switched off. ` +
            `Open the Work in the app, go to Settings, then "Item Import & Export", ` +
            `and switch on "Enable item ${action}".`,
    );
}
