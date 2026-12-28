import { IpcChannels, type DesktopLoginStartOutcome, type DesktopLoginStartView } from '../shared/ipc-contract';
import type { IpcHandleRegistry } from './execution-policy';

/**
 * Start with the computer: Windows and macOS keep the entry as a login item, Linux as a file in the
 * autostart folder of the desktop. Off until the owner asks for it, and the system is asked every
 * time, so a change made in Task Manager or the system settings shows here too.
 */

/** Passed by the login entry, so that start opens no window. macOS passes no arguments. */
export const HIDDEN_START_FLAG = '--hidden';

export const AUTOSTART_FILE = 'ever-works-desktop-node.desktop';

const MAC_APPROVAL_NOTE =
	'macOS asks you to allow it: open System Settings, General, Login Items, and turn this app on.';
const NOT_INSTALLED_NOTE = 'Only the installed app can do this, not one started from source.';
const SAVE_FAILED = 'This could not be changed on this computer. The log below says why; try again.';

interface LoginItemState {
	openAtLogin: boolean;
	wasOpenedAtLogin?: boolean;
	status?: string;
	launchItems?: ReadonlyArray<{ enabled: boolean }>;
}

/** The part of Electron's `app` this module needs, so the rules are testable without Electron. */
export interface LoginItemApp {
	isPackaged: boolean;
	getLoginItemSettings(options?: { args?: string[] }): LoginItemState;
	setLoginItemSettings(settings: { openAtLogin: boolean; args?: string[] }): void;
}

export interface LoginStartFiles {
	/** Null when there is no such file. */
	read(filePath: string): Promise<string | null>;
	/** Creates the folder when it is missing. */
	write(filePath: string, content: string): Promise<void>;
	/** A missing file is a success. */
	remove(filePath: string): Promise<void>;
}

export interface LoginStartDeps {
	platform: string;
	app: LoginItemApp;
	/** The program to start: the AppImage file itself when the app runs from one, else its executable. */
	executable: string;
	/** Full path of this app's entry in the autostart folder (Linux). */
	autostartFile: string;
	files: LoginStartFiles;
	logger: { info(message: string): void; warn(message: string): void };
}

export interface LoginStart {
	view(): Promise<DesktopLoginStartView>;
	set(enabled: unknown): Promise<DesktopLoginStartOutcome>;
	/** An AppImage has a new file name with every version: point an existing entry at the running one. */
	refresh(): Promise<void>;
	/** Whether the system started the app at sign-in, so it stays in the tray. */
	startedAtLogin(argv: readonly string[]): boolean;
}

/**
 * The program an autostart entry has to start. A running AppImage is mounted in a temporary folder,
 * so its own file is the one to start. The two variables also reach a program started from another
 * AppImage, so they count only when this program runs inside that mount.
 */
export function loginStartExecutable(execPath: string, env: Readonly<Record<string, string | undefined>>): string {
	const { APPIMAGE: appImage, APPDIR: mount } = env;
	if (!appImage || !mount) {
		return execPath;
	}
	const runsInMount = execPath.startsWith(`${mount}/`);
	if (!runsInMount) {
		return execPath;
	}
	return appImage;
}

/** One argument of an `Exec` line, quoted and escaped as the Desktop Entry Specification asks. */
function quoteExecArgument(value: string): string {
	const escaped = value.replace(/[\\"`$]/g, (character) => `\\${character}`);
	const withoutFieldCodes = escaped.replace(/%/g, '%%');
	const asEntryValue = withoutFieldCodes.replace(/\\/g, '\\\\');
	return `"${asEntryValue}"`;
}

export function autostartEntry(executable: string): string {
	const lines = [
		'[Desktop Entry]',
		'Type=Application',
		'Name=Ever Works Desktop Node',
		'Comment=Lets this computer run work for your agents',
		`Exec=${quoteExecArgument(executable)} ${HIDDEN_START_FLAG}`,
		'Terminal=false',
		'X-GNOME-Autostart-enabled=true'
	];
	return `${lines.join('\n')}\n`;
}

/** Desktops switch an entry off by writing one of these keys instead of deleting the file. */
function isAutostartEntryOn(content: string | null): boolean {
	if (content === null) {
		return false;
	}
	const switchedOff = /^\s*(Hidden\s*=\s*true|X-GNOME-Autostart-enabled\s*=\s*false)\s*$/im;
	return !switchedOff.test(content);
}

function errorMessage(error: unknown): string {
	if (error instanceof Error) {
		return error.message;
	}
	return String(error);
}

export function createLoginStart(deps: LoginStartDeps): LoginStart {
	const usesLoginItem = deps.platform === 'win32' || deps.platform === 'darwin';
	const usesAutostartFile = deps.platform === 'linux';
	const hasWay = usesLoginItem || usesAutostartFile;
	const supported = deps.app.isPackaged && hasWay;

	const loginItemView = (): DesktopLoginStartView => {
		const state = deps.app.getLoginItemSettings({ args: [HIDDEN_START_FLAG] });
		if (state.status === 'requires-approval') {
			return { supported: true, enabled: true, note: MAC_APPROVAL_NOTE };
		}
		// Task Manager keeps the entry and marks it as disabled.
		const launchItems = state.launchItems ?? [];
		const switchedOff = launchItems.some((item) => !item.enabled);
		return { supported: true, enabled: state.openAtLogin && !switchedOff };
	};

	const view = async (): Promise<DesktopLoginStartView> => {
		if (!supported) {
			return { supported: false, enabled: false, note: NOT_INSTALLED_NOTE };
		}
		if (usesLoginItem) {
			return loginItemView();
		}
		const content = await deps.files.read(deps.autostartFile);
		return { supported: true, enabled: isAutostartEntryOn(content) };
	};

	const write = async (enabled: boolean): Promise<void> => {
		if (usesLoginItem) {
			deps.app.setLoginItemSettings({ openAtLogin: enabled, args: [HIDDEN_START_FLAG] });
			return;
		}
		if (enabled) {
			await deps.files.write(deps.autostartFile, autostartEntry(deps.executable));
			return;
		}
		await deps.files.remove(deps.autostartFile);
	};

	return {
		view,
		set: async (enabled) => {
			const before = await view();
			if (!before.supported || typeof enabled !== 'boolean') {
				return { ok: false, loginStart: before, error: before.note ?? SAVE_FAILED };
			}
			try {
				await write(enabled);
			} catch (error) {
				deps.logger.warn(`Could not change the start at sign-in: ${errorMessage(error)}`);
				return { ok: false, loginStart: before, error: SAVE_FAILED };
			}
			const after = await view();
			if (after.enabled !== enabled) {
				deps.logger.warn('The system did not keep the change of the start at sign-in.');
				return { ok: false, loginStart: after, error: SAVE_FAILED };
			}
			deps.logger.info(`Start at sign-in is on: ${enabled}`);
			return { ok: true, loginStart: after };
		},
		refresh: async () => {
			if (!supported || !usesAutostartFile) {
				return;
			}
			const content = await deps.files.read(deps.autostartFile);
			const wanted = autostartEntry(deps.executable);
			if (!isAutostartEntryOn(content) || content === wanted) {
				return;
			}
			await deps.files.write(deps.autostartFile, wanted);
		},
		startedAtLogin: (argv) => {
			if (deps.platform === 'darwin') {
				return deps.app.getLoginItemSettings().wasOpenedAtLogin === true;
			}
			return argv.includes(HIDDEN_START_FLAG);
		}
	};
}

export function registerLoginStartIpc(
	ipc: IpcHandleRegistry,
	handlers: {
		get(): Promise<DesktopLoginStartView>;
		set(enabled: unknown): Promise<DesktopLoginStartOutcome>;
	}
): void {
	ipc.handle(IpcChannels.getLoginStart, () => handlers.get());
	ipc.handle(IpcChannels.setLoginStart, (_event, enabled) => handlers.set(enabled));
}
