import { describe, expect, it } from 'vitest';
import { WINDOWS_REQUIRED_ENV_NAMES, withWindowsRequiredEnv } from '../windows-env.js';

/** A worker's environment as Windows reports it: mixed-case names. */
const WORKER_ENV: NodeJS.ProcessEnv = {
	SystemRoot: 'C:\\Windows',
	windir: 'C:\\Windows',
	Path: 'C:\\Windows\\system32;C:\\Tools',
	TEMP: 'C:\\Temp',
	USERNAME: 'worker',
	USERPROFILE: 'C:\\Users\\worker',
	EW_TEST_WORKER_SECRET: 'invented-worker-secret-0042'
};

describe('withWindowsRequiredEnv', () => {
	it('lists the eleven variables libuv adds back', () => {
		expect([...WINDOWS_REQUIRED_ENV_NAMES].sort()).toEqual([
			'HOMEDRIVE',
			'HOMEPATH',
			'LOGONSERVER',
			'PATH',
			'SYSTEMDRIVE',
			'SYSTEMROOT',
			'TEMP',
			'USERDOMAIN',
			'USERNAME',
			'USERPROFILE',
			'WINDIR'
		]);
	});

	it('on Windows, an empty env gets the system variables the worker has', () => {
		expect(withWindowsRequiredEnv({}, 'win32', WORKER_ENV)).toEqual({
			SYSTEMROOT: 'C:\\Windows',
			WINDIR: 'C:\\Windows',
			PATH: 'C:\\Windows\\system32;C:\\Tools',
			TEMP: 'C:\\Temp',
			USERNAME: 'worker',
			USERPROFILE: 'C:\\Users\\worker'
		});
	});

	it('on Windows, nothing else from the worker environment reaches the child', () => {
		const childEnv = withWindowsRequiredEnv({}, 'win32', WORKER_ENV);

		expect(Object.keys(childEnv)).not.toContain('EW_TEST_WORKER_SECRET');
		expect(Object.values(childEnv)).not.toContain('invented-worker-secret-0042');
	});

	it('a value the caller set wins, whatever the case of its name', () => {
		const childEnv = withWindowsRequiredEnv(
			{ path: 'D:\\Only', SystemRoot: 'D:\\Win', TERM_LABEL: 'kept' },
			'win32',
			WORKER_ENV
		);

		expect(childEnv.path).toBe('D:\\Only');
		expect(childEnv.SystemRoot).toBe('D:\\Win');
		expect(childEnv.TERM_LABEL).toBe('kept');
		expect(childEnv).not.toHaveProperty('PATH');
		expect(childEnv).not.toHaveProperty('SYSTEMROOT');
		expect(childEnv.WINDIR).toBe('C:\\Windows');
	});

	it.each(['linux', 'darwin'])('on %s, the caller env is passed as given', (platform) => {
		expect(withWindowsRequiredEnv({}, platform, WORKER_ENV)).toEqual({});
		expect(withWindowsRequiredEnv({ LANG: 'C.UTF-8' }, platform, WORKER_ENV)).toEqual({ LANG: 'C.UTF-8' });
	});

	it('never changes the caller object', () => {
		const callerEnv = { LANG: 'C.UTF-8' };

		withWindowsRequiredEnv(callerEnv, 'win32', WORKER_ENV);

		expect(callerEnv).toEqual({ LANG: 'C.UTF-8' });
	});
});
