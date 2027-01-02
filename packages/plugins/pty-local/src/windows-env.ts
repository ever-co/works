/**
 * The system variables Node's own `child_process.spawn` adds back on Windows
 * when the caller's env leaves them out: libuv's `required_vars` (a child that
 * Node 26.13.1, libuv 1.52.1, spawns with `env: {}` sees exactly these).
 * ConPTY adds none, and an empty block makes the child exit 87 before it runs,
 * so the PTY path fills the same list to start what the pipe floor starts.
 */
export const WINDOWS_REQUIRED_ENV_NAMES: readonly string[] = [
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
];

/** A variable's value whatever the case of its name, as Windows reads it. */
function readIgnoringCase(env: NodeJS.ProcessEnv, upperName: string): string | undefined {
	for (const [key, value] of Object.entries(env)) {
		if (key.toUpperCase() === upperName) {
			return value;
		}
	}
	return undefined;
}

/**
 * The env a PTY child gets: the caller's, plus on Windows each required
 * system variable the caller left out, read from `parentEnv`. A name the
 * caller set, in any case, keeps the caller's value; nothing else from
 * `parentEnv` is passed on. Other platforms get the caller's env unchanged.
 */
export function withWindowsRequiredEnv(
	env: Readonly<Record<string, string>>,
	platform: string,
	parentEnv: NodeJS.ProcessEnv
): Record<string, string> {
	const childEnv: Record<string, string> = { ...env };
	if (platform !== 'win32') {
		return childEnv;
	}
	const callerNames = new Set(Object.keys(env).map((name) => name.toUpperCase()));
	for (const name of WINDOWS_REQUIRED_ENV_NAMES) {
		if (callerNames.has(name)) {
			continue;
		}
		const value = readIgnoringCase(parentEnv, name);
		if (value !== undefined) {
			childEnv[name] = value;
		}
	}
	return childEnv;
}
