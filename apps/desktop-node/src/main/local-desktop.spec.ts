import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCAL_DESKTOP_API_URL } from '../shared/ipc-contract';
import {
	DESKTOP_ENV_FILE_NAME,
	desktopEnvFilePaths,
	findLocalDesktopApiUrl,
	loadApiHostChoice,
	localDesktopApiUrlFromEnv,
	movedLocalDesktopApiUrl,
	normalizeApiHostChoice,
	parseDesktopEnvFile,
	resolveLocalDesktopApiUrl,
	saveApiHostChoice,
	type DesktopEnvIo
} from './local-desktop';

const APP_DATA = '/home/me/.config';
const DEV_ENV = `${APP_DATA}/ever-works-desktop/${DESKTOP_ENV_FILE_NAME}`;
const PRODUCT_ENV = `${APP_DATA}/Ever Works Desktop/${DESKTOP_ENV_FILE_NAME}`;

/** A fake filesystem: path → [content, mtime]. */
function envIo(files: Record<string, [string, number]>): DesktopEnvIo {
	return {
		readFile: (file) => files[file]?.[0],
		mtimeMs: (file) => files[file]?.[1],
		join: (...segments) => path.posix.join(...segments)
	};
}

/** What Ever Works Desktop writes after moving its API off a busy 3100 (`localStackEnvEntries`). */
const MOVED_ENV = [
	'# Ever Works Desktop',
	'PORT=3101',
	'API_URL=http://127.0.0.1:3101',
	'NEXT_PUBLIC_API_URL=http://127.0.0.1:3101',
	'WEB_URL=http://localhost:3000',
	'ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000,http://[::1]:3000'
].join('\n');

describe('parseDesktopEnvFile', () => {
	it('reads the desktop env file the way the desktop does: comments, blanks, CRLF and quotes', () => {
		expect(
			parseDesktopEnvFile('# c\r\n\r\nPORT=3105\r\nAPI_URL="http://127.0.0.1:3105"\r\nbroken\r\n=x\n')
		).toEqual({
			PORT: '3105',
			API_URL: 'http://127.0.0.1:3105'
		});
	});
});

describe('localDesktopApiUrlFromEnv', () => {
	it('takes the API_URL the desktop wrote', () => {
		expect(localDesktopApiUrlFromEnv(parseDesktopEnvFile(MOVED_ENV))).toBe('http://127.0.0.1:3101');
		expect(localDesktopApiUrlFromEnv({ API_URL: 'http://localhost:3100/' })).toBe('http://localhost:3100');
		expect(localDesktopApiUrlFromEnv({ API_URL: 'http://[::1]:3102' })).toBe('http://[::1]:3102');
	});

	it('reads no URL out of a value carrying an inline comment, as the desktop itself does', () => {
		// The desktop's parser keeps `# note` in the value too, so its own port check rejects it and it rewrites the key.
		const env = parseDesktopEnvFile('PORT=3101 # note\nAPI_URL=http://127.0.0.1:3101 # note');
		expect(env.PORT).toBe('3101 # note');
		expect(localDesktopApiUrlFromEnv(env)).toBeUndefined();
	});

	it('falls back to PORT on the loopback address the API listens on', () => {
		expect(localDesktopApiUrlFromEnv({ PORT: '3107' })).toBe('http://127.0.0.1:3107');
		expect(localDesktopApiUrlFromEnv({ API_URL: 'not a url', PORT: ' 3108 ' })).toBe('http://127.0.0.1:3108');
	});

	it('never follows a non-loopback API_URL, and reads nothing from an env file without a usable port', () => {
		expect(localDesktopApiUrlFromEnv({ API_URL: 'https://api.ever.works', PORT: '3109' })).toBe(
			'http://127.0.0.1:3109'
		);
		expect(localDesktopApiUrlFromEnv({ API_URL: 'https://api.ever.works' })).toBeUndefined();
		expect(localDesktopApiUrlFromEnv({ API_URL: 'ftp://127.0.0.1:3100' })).toBeUndefined();
		for (const port of ['', '0', '65536', 'abc', '31 00']) {
			expect(localDesktopApiUrlFromEnv({ PORT: port })).toBeUndefined();
		}
		expect(localDesktopApiUrlFromEnv({})).toBeUndefined();
	});
});

describe('findLocalDesktopApiUrl / resolveLocalDesktopApiUrl', () => {
	it("looks in the desktop's userData folder, by package name and by product name", () => {
		expect(desktopEnvFilePaths(envIo({}), APP_DATA)).toEqual([DEV_ENV, PRODUCT_ENV]);
	});

	it('uses the API URL the desktop wrote after it moved the port', () => {
		const io = envIo({ [DEV_ENV]: [MOVED_ENV, 1] });
		expect(findLocalDesktopApiUrl(io, APP_DATA)).toBe('http://127.0.0.1:3101');
		expect(resolveLocalDesktopApiUrl(io, APP_DATA)).toBe('http://127.0.0.1:3101');
	});

	it('falls back to port 3100 only when the desktop wrote nothing usable', () => {
		expect(resolveLocalDesktopApiUrl(envIo({}), APP_DATA)).toBe(LOCAL_DESKTOP_API_URL);
		expect(resolveLocalDesktopApiUrl(envIo({ [DEV_ENV]: ['DATABASE_TYPE=sqlite', 1] }), APP_DATA)).toBe(
			LOCAL_DESKTOP_API_URL
		);
		expect(LOCAL_DESKTOP_API_URL).toBe('http://127.0.0.1:3100');
	});

	it('takes the most recently written env file when both folders have one', () => {
		const older = 'PORT=3103';
		const newer = 'PORT=3104';
		expect(findLocalDesktopApiUrl(envIo({ [DEV_ENV]: [older, 1], [PRODUCT_ENV]: [newer, 2] }), APP_DATA)).toBe(
			'http://127.0.0.1:3104'
		);
		expect(findLocalDesktopApiUrl(envIo({ [DEV_ENV]: [newer, 2], [PRODUCT_ENV]: [older, 1] }), APP_DATA)).toBe(
			'http://127.0.0.1:3104'
		);
		// A newer file that names no port does not hide an older one that does.
		expect(findLocalDesktopApiUrl(envIo({ [DEV_ENV]: [older, 1], [PRODUCT_ENV]: ['X=1', 2] }), APP_DATA)).toBe(
			'http://127.0.0.1:3103'
		);
	});

	it('skips a file that exists but cannot be read', () => {
		const io: DesktopEnvIo = { ...envIo({ [DEV_ENV]: ['PORT=3105', 1] }), readFile: () => undefined };
		expect(findLocalDesktopApiUrl(io, APP_DATA)).toBeUndefined();
	});
});

describe('movedLocalDesktopApiUrl', () => {
	it('moves a node enrolled against the local desktop to the URL the desktop wrote', () => {
		expect(movedLocalDesktopApiUrl('local-desktop', 'http://127.0.0.1:3100', 'http://127.0.0.1:3101')).toBe(
			'http://127.0.0.1:3101'
		);
		expect(movedLocalDesktopApiUrl('local-desktop', 'http://localhost:3100', 'http://127.0.0.1:3100')).toBe(
			'http://127.0.0.1:3100'
		);
	});

	it('leaves the URL alone when it did not change', () => {
		expect(movedLocalDesktopApiUrl('local-desktop', 'http://127.0.0.1:3101/', 'http://127.0.0.1:3101')).toBe(
			undefined
		);
	});

	it('never moves a node enrolled against another host, or one enrolled before the choice was recorded', () => {
		for (const host of ['self-hosted', 'cloud', undefined] as const) {
			expect(movedLocalDesktopApiUrl(host, 'http://127.0.0.1:3100', 'http://127.0.0.1:3101')).toBeUndefined();
		}
	});

	it('leaves a stored URL it cannot parse alone', () => {
		expect(movedLocalDesktopApiUrl('local-desktop', 'not a url', 'http://127.0.0.1:3101')).toBeUndefined();
	});
});

describe('API host choice file', () => {
	const FILE = '/u/node-api-host.json';
	const memoryFs = () => {
		const files = new Map<string, string>();
		return {
			files,
			readFile: async (file: string) => files.get(file) ?? null,
			writeFile: async (file: string, content: string) => {
				files.set(file, content);
			}
		};
	};

	it('round-trips the choice of an enrollment, and reads a missing or broken file as none', async () => {
		const fs = memoryFs();
		expect(await loadApiHostChoice(fs, FILE, 'node-1')).toBeUndefined();
		await saveApiHostChoice(fs, FILE, { host: 'local-desktop', nodeId: 'node-1' });
		expect(JSON.parse(fs.files.get(FILE) ?? '')).toEqual({ version: 1, host: 'local-desktop', nodeId: 'node-1' });
		expect(await loadApiHostChoice(fs, FILE, 'node-1')).toBe('local-desktop');
		for (const junk of [
			'{ broken',
			'null',
			'"local-desktop"',
			'{"host":"elsewhere","nodeId":"node-1"}',
			'{"host":"local-desktop"}'
		]) {
			fs.files.set(FILE, junk);
			expect(await loadApiHostChoice(fs, FILE, 'node-1')).toBeUndefined();
		}
	});

	it('ignores a record left by another enrollment', async () => {
		const fs = memoryFs();
		await saveApiHostChoice(fs, FILE, { host: 'local-desktop', nodeId: 'old-node' });
		expect(await loadApiHostChoice(fs, FILE, 'new-node')).toBeUndefined();
	});

	it('accepts only the known host choices', () => {
		expect(normalizeApiHostChoice('local-desktop')).toBe('local-desktop');
		expect(normalizeApiHostChoice('self-hosted')).toBe('self-hosted');
		expect(normalizeApiHostChoice('cloud')).toBe('cloud');
		expect(normalizeApiHostChoice('LOCAL-DESKTOP')).toBeUndefined();
		expect(normalizeApiHostChoice(undefined)).toBeUndefined();
	});
});
