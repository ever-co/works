// Runs ledger (AW-09) — unit spec for `GET /api/runs/export`.
//
// Focus: whose runs are read, the refusal before the first byte, and a file
// that is either whole or visibly broken.
jest.mock('@ever-works/agent/agents', () => ({
    RunLedgerService: class RunLedgerService {},
    RunReceiptService: class RunReceiptService {},
}));
jest.mock('../auth', () => ({
    AuthSessionGuard: class AuthSessionGuard {},
    CurrentUser: () => () => undefined,
}));
jest.mock('../scope', () => ({ ScopeContextService: class ScopeContextService {} }));

import { BadRequestException } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { RunLedgerExportRow } from '@ever-works/contracts';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { RunsExportQueryDto } from './dto/run-ledger.dto';
import { RunsController } from './runs.controller';

const AUTH = { userId: 'user-1' } as AuthenticatedUser;
const SCOPE = { tenantId: 'tenant-1', organizationId: 'org-1' };
const AGENT = '0b7e7c1e-6f6a-4c55-9a4c-1f2b3c4d5e6f';

function row(runId: string, over: Partial<RunLedgerExportRow> = {}): RunLedgerExportRow {
    return {
        startedAt: '2026-11-03T09:00:00.000Z',
        finishedAt: null,
        createdAt: '2026-11-03T08:59:00.000Z',
        durationMs: null,
        agentName: 'Ops',
        triggerKind: 'manual',
        status: 'running',
        modelId: null,
        totalTokens: null,
        costCents: null,
        missionTitle: null,
        taskTitle: null,
        workName: null,
        summary: null,
        agentId: AGENT,
        taskId: null,
        workId: null,
        runId,
        ...over,
    };
}

function response() {
    const sent: string[] = [];
    const headers: Record<string, string> = {};
    return {
        sent,
        headers,
        destroyed: false,
        setHeader: (name: string, value: string) => {
            headers[name] = value;
        },
        write: (chunk: string) => sent.push(chunk),
        end: jest.fn(),
        destroy: jest.fn(),
    };
}

describe('RunsController — GET /api/runs/export', () => {
    let createExport: jest.Mock;
    let controller: RunsController;

    function fileOf(batches: AsyncIterable<RunLedgerExportRow[]>, lastDay = '2026-11-30') {
        createExport.mockResolvedValue({ firstDay: '2026-11-01', lastDay, batches });
    }

    beforeEach(() => {
        createExport = jest.fn();
        controller = new RunsController(
            { createExport } as never,
            {} as never,
            { getScope: () => SCOPE } as never,
        );
    });

    it('is declared before the :runId route', () => {
        const paths = Object.getOwnPropertyNames(RunsController.prototype)
            .filter((name) => name !== 'constructor')
            .map((name) =>
                Reflect.getMetadata(
                    PATH_METADATA,
                    (RunsController.prototype as unknown as Record<string, object>)[name],
                ),
            );
        expect(paths.indexOf('export')).toBeGreaterThan(-1);
        expect(paths.indexOf('export')).toBeLessThan(paths.indexOf(':runId/receipt'));
    });

    it('streams the filtered runs of the signed-in user, batch by batch', async () => {
        async function* batches() {
            yield [row('run-1', { costCents: 4 })];
            yield [row('run-2')];
        }
        fileOf(batches());
        const res = response();

        await controller.exportCsv(AUTH, res, {
            granularity: 'month',
            date: '2026-11-03',
            timezone: 'Europe/Sofia',
            agentId: [AGENT],
            status: ['completed'],
        });

        expect(createExport).toHaveBeenCalledWith(
            'user-1',
            {
                granularity: 'month',
                date: '2026-11-03',
                timezone: 'Europe/Sofia',
                filters: expect.objectContaining({ agentIds: [AGENT], statuses: ['completed'] }),
            },
            SCOPE,
        );
        expect(res.headers['Content-Type']).toBe('text/csv; charset=utf-8');
        expect(res.headers['Content-Disposition']).toBe(
            'attachment; filename="runs-2026-11-01-2026-11-30.csv"',
        );
        expect(res.sent).toHaveLength(3);
        expect(res.sent[0]).toMatch(/^startedAt,finishedAt,/);
        expect(res.sent[1]).toMatch(/,run-1\n$/);
        expect(res.sent[2]).toMatch(/,run-2\n$/);
        expect(res.end).toHaveBeenCalledTimes(1);
    });

    it('names a one-day file after that day and still writes the header when nothing ran', async () => {
        async function* none(): AsyncGenerator<RunLedgerExportRow[]> {}
        fileOf(none(), '2026-11-01');
        const res = response();

        await controller.exportCsv(AUTH, res, {});

        expect(res.headers['Content-Disposition']).toBe(
            'attachment; filename="runs-2026-11-01.csv"',
        );
        expect(res.sent).toHaveLength(1);
    });

    it('answers 400 with the limit before any byte when the export is too large', async () => {
        const tooLarge = Object.assign(new Error('That is more than 50000 runs.'), {
            name: 'RunLedgerExportTooLargeError',
            reason: 'rows',
            limit: 50_000,
            actual: 50_001,
        });
        createExport.mockRejectedValue(tooLarge);
        const res = response();

        const refusal = await controller.exportCsv(AUTH, res, {}).catch((error: unknown) => error);

        expect(refusal).toBeInstanceOf(BadRequestException);
        expect((refusal as BadRequestException).getResponse()).toEqual({
            code: 'runs.exportTooLarge',
            reason: 'rows',
            limit: 50_000,
            actual: 50_001,
            message: 'That is more than 50000 runs.',
        });
        expect(res.sent).toEqual([]);
        expect(res.end).not.toHaveBeenCalled();
    });

    it('answers a normal error when the first read fails', async () => {
        async function* broken(): AsyncGenerator<RunLedgerExportRow[]> {
            throw new Error('database gone');
        }
        fileOf(broken());
        const res = response();

        await expect(controller.exportCsv(AUTH, res, {})).rejects.toThrow('database gone');
        expect(res.sent).toEqual([]);
    });

    it('cuts the connection when a later read fails, so half a file never looks whole', async () => {
        async function* broken() {
            yield [row('run-1')];
            throw new Error('database gone');
        }
        fileOf(broken());
        const res = response();

        await controller.exportCsv(AUTH, res, {});

        expect(res.destroy).toHaveBeenCalledTimes(1);
        expect(res.end).not.toHaveBeenCalled();
    });

    it('accepts the ledger filters and csv, and no way to name another user', async () => {
        const problems = async (payload: Record<string, unknown>) => {
            const query = plainToInstance(RunsExportQueryDto, payload);
            const errors = await validate(query, { whitelist: true, forbidNonWhitelisted: true });
            return errors.map((error) => error.property);
        };
        expect(await problems({ format: 'csv', status: 'failed,cancelled' })).toEqual([]);
        expect(await problems({ format: 'xlsx' })).toEqual(['format']);
        expect(await problems({ userId: AGENT })).toEqual(['userId']);
        expect(await problems({ organizationId: AGENT })).toEqual(['organizationId']);
    });
});
