/**
 * The workers' bash tools, built as `modification-worker.ts` and `url-worker.ts` build them, through
 * the installed `just-bash` and `bash-tool` on a real temporary workspace. The worker specs mock
 * both, so only this suite sees an update that changes how a command reads or writes the workspace.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBashTool, type CommandResult } from 'bash-tool';
import { Bash, ReadWriteFs } from 'just-bash';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const CALL = { toolCallId: 'call-1', messages: [] };

describe('the worker bash tools through the installed just-bash and bash-tool', () => {
	let outside: string;
	let workspace: string;

	beforeEach(async () => {
		outside = await mkdtemp(join(tmpdir(), 'agent-pipeline-bash-'));
		workspace = join(outside, 'workspace');
		await mkdir(join(workspace, 'items'), { recursive: true });
		await writeFile(join(workspace, 'items', 'seed-trays.yml'), 'name: Seed trays\nprice: 12\n');
		await writeFile(join(outside, 'secret.txt'), 'outside the workspace');
	});

	afterEach(async () => {
		await rm(outside, { recursive: true, force: true });
	});

	async function workerTools() {
		const fs = new ReadWriteFs({ root: workspace });
		const bashInstance = new Bash({ fs });
		const { tools } = await createBashTool({ sandbox: bashInstance, destination: '/' });
		return { fs, tools };
	}

	async function runBash(command: string): Promise<CommandResult> {
		const { tools } = await workerTools();
		const execute = tools.bash.execute;
		if (!execute) {
			throw new Error('The installed bash tool has no execute function');
		}
		const result = await execute({ command }, CALL);
		if (Symbol.asyncIterator in result) {
			throw new Error('The installed bash tool streamed its result');
		}
		return result;
	}

	it('reads and changes workspace files from the workspace root', async () => {
		const read = await runBash('cat /items/seed-trays.yml');
		expect(read.exitCode).toBe(0);
		expect(read.stdout).toContain('name: Seed trays');

		const write = await runBash("sed -i 's/price: 12/price: 14/' /items/seed-trays.yml");
		expect(write.exitCode).toBe(0);
		expect(await readFile(join(workspace, 'items', 'seed-trays.yml'), 'utf8')).toContain('price: 14');
	});

	it('writes a new file through the sandbox file system the url worker uses', async () => {
		const { fs } = await workerTools();

		await fs.writeFile('/items/watering-cans.yml', 'name: Watering cans\n');

		expect(await readFile(join(workspace, 'items', 'watering-cans.yml'), 'utf8')).toBe('name: Watering cans\n');
		expect(await fs.readFile('/items/watering-cans.yml')).toBe('name: Watering cans\n');
	});

	it('does not read a file above the workspace root', async () => {
		const result = await runBash('cat /../secret.txt');

		expect(result.stdout).not.toContain('outside the workspace');
	});
});
