import { registerComputerAction } from '../registry';

/**
 * Desktop view & control (FL-07): what this epic registers IN THE BROWSER
 * (README D9): the "Desktop" button in every computer page's header, taking
 * the place of FL-01's disabled placeholder, behind `FLEET_DESKTOP_ENABLED`.
 * It acts in the `desktop` family, the one the server asks for to watch.
 *
 * The Desktop tab it opens renders on the server and is registered in
 * `./fl-07-desktop.server.ts`. Client-safe (imported by client components
 * through `./index`).
 */
export const OPEN_DESKTOP_ACTION_ID = 'fl-07.open-desktop';

registerComputerAction({
    id: OPEN_DESKTOP_ACTION_ID,
    placement: 'header',
    order: 20,
    epic: 'FL-07',
    flag: 'FLEET_DESKTOP_ENABLED',
    family: 'desktop',
    replaces: 'desktop',
    load: () => import('../desktop/OpenDesktopAction'),
});
