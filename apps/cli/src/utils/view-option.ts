import { CommandRefusal } from './script-command';

const VIEWS = ['mine', 'shared', 'organization'];

/** Whose rows a list shows. The platform answers a view it does not know with your own rows. */
export function readView(view: string | undefined): string | undefined {
    if (view !== undefined && !VIEWS.includes(view)) {
        throw new CommandRefusal('invalid', `--view: use one of ${VIEWS.join(', ')}.`, {
            option: '--view',
        });
    }
    return view;
}
