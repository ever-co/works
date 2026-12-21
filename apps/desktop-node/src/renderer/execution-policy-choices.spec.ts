import { describe, expect, it } from 'vitest';
import { EXECUTION_POLICY_CHOICES, executionPolicyToggle } from './execution-policy-choices';

/** Control 18 — the status window's execution policy switches. */
describe('the execution policy choices', () => {
	it('offers the three switches the command line names, shell commands first', () => {
		expect(EXECUTION_POLICY_CHOICES.map((choice) => choice.key)).toEqual([
			'allowShellCommands',
			'allowSkipPermissions',
			'restrictedMode'
		]);
	});

	it('sends only the switch that was flipped', () => {
		const policy = { allowSkipPermissions: false, allowShellCommands: false, restrictedMode: true };
		expect(executionPolicyToggle(policy, 'allowShellCommands')).toEqual({ allowShellCommands: true });
		expect(executionPolicyToggle(policy, 'restrictedMode')).toEqual({ restrictedMode: false });
	});
});
