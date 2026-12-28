import { describe, expect, it, vi } from 'vitest';
import {
	autostartEntry,
	createLoginStart,
	loginStartExecutable,
	type LoginItemApp,
	type LoginStartFiles
} from './login-start';

const AUTOSTART = '/home/marie/.config/autostart/ever-works-desktop-node.desktop';

function memoryFiles(initial: Record<string, string> = {}) {
	const stored = new Map(Object.entries(initial));
	const files: LoginStartFiles = {
		read: async (filePath) => stored.get(filePath) ?? null,
		write: async (filePath, content) => void stored.set(filePath, content),
		remove: async (filePath) => void stored.delete(filePath)
	};
	return { files, stored };
}

function loginItemApp(overrides: Partial<LoginItemApp> = {}) {
	let openAtLogin = false;
	const app: LoginItemApp = {
		isPackaged: true,
		getLoginItemSettings: () => ({ openAtLogin }),
		setLoginItemSettings: vi.fn((settings: { openAtLogin: boolean }) => {
			openAtLogin = settings.openAtLogin;
		}),
		...overrides
	};
	return app;
}

function setup(platform: string, app: LoginItemApp, initial: Record<string, string> = {}, executable = '/opt/node') {
	const { files, stored } = memoryFiles(initial);
	const logger = { info: vi.fn(), warn: vi.fn() };
	const loginStart = createLoginStart({ platform, app, executable, autostartFile: AUTOSTART, files, logger });
	return { loginStart, stored };
}

describe('start with the computer', () => {
	it('is off until the owner asks, then registers a start that stays hidden', async () => {
		const app = loginItemApp();
		const { loginStart } = setup('win32', app);
		expect(await loginStart.view()).toEqual({ supported: true, enabled: false });

		expect(await loginStart.set(true)).toEqual({ ok: true, loginStart: { supported: true, enabled: true } });
		expect(app.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true, args: ['--hidden'] });
		expect(loginStart.startedAtLogin(['app.exe', '--hidden'])).toBe(true);
		expect(loginStart.startedAtLogin(['app.exe'])).toBe(false);
	});

	it('shows it as off when Task Manager switched the entry off', async () => {
		const app = loginItemApp({
			getLoginItemSettings: () => ({ openAtLogin: true, launchItems: [{ enabled: false }] })
		});
		const { loginStart } = setup('win32', app);
		expect((await loginStart.view()).enabled).toBe(false);
	});

	it('says what to do when macOS waits for an approval, and knows a start at sign-in', async () => {
		const app = loginItemApp({
			getLoginItemSettings: () => ({ openAtLogin: false, status: 'requires-approval', wasOpenedAtLogin: true })
		});
		const { loginStart } = setup('darwin', app);
		const outcome = await loginStart.set(true);
		expect(outcome.ok).toBe(true);
		expect(outcome.loginStart.note).toContain('Login Items');
		expect(loginStart.startedAtLogin([])).toBe(true);
	});

	it('writes and removes an autostart file on Linux', async () => {
		const { loginStart, stored } = setup('linux', loginItemApp());
		await loginStart.set(true);
		expect(stored.get(AUTOSTART)).toContain('Exec="/opt/node" --hidden\n');
		expect((await loginStart.view()).enabled).toBe(true);

		await loginStart.set(false);
		expect(stored.has(AUTOSTART)).toBe(false);
	});

	it('points an existing entry at the new AppImage, and leaves a switched off one alone', async () => {
		const old = autostartEntry('/home/marie/node-1.AppImage');
		const updated = setup('linux', loginItemApp(), { [AUTOSTART]: old }, '/home/marie/node-2.AppImage');
		await updated.loginStart.refresh();
		expect(updated.stored.get(AUTOSTART)).toContain('node-2.AppImage');

		const off = old.replace('enabled=true', 'enabled=false');
		const switchedOff = setup('linux', loginItemApp(), { [AUTOSTART]: off }, '/home/marie/node-2.AppImage');
		await switchedOff.loginStart.refresh();
		expect(switchedOff.stored.get(AUTOSTART)).toBe(off);
		expect((await switchedOff.loginStart.view()).enabled).toBe(false);
	});

	it('starts the AppImage file itself, but not the AppImage of a parent program', () => {
		const env = { APPIMAGE: '/home/marie/node.AppImage', APPDIR: '/tmp/.mount_node' };
		expect(loginStartExecutable('/tmp/.mount_node/ever-works-desktop-node', env)).toBe(env.APPIMAGE);
		expect(loginStartExecutable('/opt/node/ever-works-desktop-node', env)).toBe(
			'/opt/node/ever-works-desktop-node'
		);
	});

	it('escapes the special characters of a path', () => {
		expect(autostartEntry('/opt/100% "a" $b')).toContain('Exec="/opt/100%% \\\\"a\\\\" \\\\$b" --hidden');
		// One backslash is four in the file: doubled for the quoted argument, then for the entry value.
		expect(autostartEntry('/opt/a\\b')).toContain(String.raw`Exec="/opt/a\\\\b" --hidden`);
	});

	it('keeps what the system has when the change is refused, or when the app runs from source', async () => {
		const refusing = loginItemApp({
			setLoginItemSettings: () => {
				throw new Error('denied');
			}
		});
		const refused = await setup('win32', refusing).loginStart.set(true);
		expect(refused).toMatchObject({ ok: false, loginStart: { enabled: false } });
		expect(refused.error).toBeTruthy();

		const fromSource = await setup('win32', loginItemApp({ isPackaged: false })).loginStart.set(true);
		expect(fromSource).toMatchObject({ ok: false, loginStart: { supported: false } });
	});
});
