import { describe, expect, it } from 'vitest';
import { runLedgerExportHeader, runLedgerExportLine, type RunLedgerExportRow } from './run-ledger.export.js';

function row(over: Partial<RunLedgerExportRow> = {}): RunLedgerExportRow {
	return {
		startedAt: '2026-11-03T09:00:00.000Z',
		finishedAt: '2026-11-03T09:01:12.000Z',
		createdAt: '2026-11-03T08:59:00.000Z',
		durationMs: 72_000,
		agentName: 'Ops',
		triggerKind: 'heartbeat',
		status: 'completed',
		modelId: 'model-a',
		totalTokens: 900,
		costCents: 4,
		missionTitle: null,
		taskTitle: 'Answer the inbox',
		workName: 'Garden shop',
		summary: 'Checked the inbox',
		agentId: 'agent-1',
		taskId: 'task-1',
		workId: 'work-1',
		runId: 'run-1',
		...over
	};
}

describe('runs ledger CSV', () => {
	it('writes one cell per column, in the order of the header', () => {
		expect(runLedgerExportHeader()).toBe(
			'startedAt,finishedAt,createdAt,durationMs,agentName,triggerKind,status,modelId,totalTokens,costCents,' +
				'missionTitle,taskTitle,workName,summary,agentId,taskId,workId,runId\n'
		);
		expect(runLedgerExportLine(row())).toBe(
			'2026-11-03T09:00:00.000Z,2026-11-03T09:01:12.000Z,2026-11-03T08:59:00.000Z,72000,Ops,heartbeat,' +
				'completed,model-a,900,4,,Answer the inbox,Garden shop,Checked the inbox,agent-1,task-1,work-1,run-1\n'
		);
	});

	it('keeps an unknown cost apart from a cost of zero', () => {
		const costOf = (costCents: number | null) => runLedgerExportLine(row({ costCents })).split(',')[9];
		expect(costOf(null)).toBe('');
		expect(costOf(0)).toBe('0');
	});

	it('quotes commas and line breaks, and never lets a cell start a formula', () => {
		const line = runLedgerExportLine(row({ agentName: '=HYPERLINK("x")', summary: 'one, two\nthree' }));
		expect(line).toContain(`"'=HYPERLINK(""x"")"`);
		expect(line).toContain('"one, two\nthree"');
		for (const start of ['+', '-', '@']) {
			expect(runLedgerExportLine(row({ workName: `${start}1` }))).toContain(`,'${start}1,`);
		}
	});
});
