import type { DesktopExecutionPolicySwitch, DesktopExecutionPolicyView } from '../shared/ipc-contract';

/** Control 18 — the local execution policy switches in the order the status window shows them. */
export const EXECUTION_POLICY_CHOICES: ReadonlyArray<{
	key: DesktopExecutionPolicySwitch;
	label: string;
	hint: string;
}> = [
	{
		key: 'allowShellCommands',
		label: 'Run shell commands from jobs',
		hint: 'setup, command steps and acceptance checks; off by default'
	},
	{
		key: 'allowSkipPermissions',
		label: 'Let jobs turn off the model CLI permission checks',
		hint: 'skip-permissions; off by default'
	},
	{
		key: 'restrictedMode',
		label: 'Start Claude Code in restricted mode',
		hint: 'on by default; turn it off only if Claude Code signs in through its settings file'
	}
];

/** The change that flips one switch. Only that switch is sent, so the others stay as stored. */
export function executionPolicyToggle(
	policy: DesktopExecutionPolicyView,
	key: DesktopExecutionPolicySwitch
): Partial<DesktopExecutionPolicyView> {
	const change: Partial<DesktopExecutionPolicyView> = {};
	change[key] = !policy[key];
	return change;
}
