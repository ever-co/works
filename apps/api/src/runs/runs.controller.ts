import {
    BadRequestException,
    Controller,
    Get,
    Header,
    HttpCode,
    HttpStatus,
    Logger,
    NotFoundException,
    Optional,
    Param,
    ParseUUIDPipe,
    Query,
    Res,
    UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { RunLedgerService, RunReceiptService, type OpenRunsPage } from '@ever-works/agent/agents';
import type { RunLedgerExport, RunLedgerExportTooLargeError } from '@ever-works/agent/agents';
import {
    RUN_LEDGER_EXPORT_TOO_LARGE_CODE,
    runLedgerExportHeader,
    runLedgerExportLine,
} from '@ever-works/contracts';
import type {
    RunCalendarMonth,
    RunLedgerExportRefusal,
    RunLedgerPage,
    RunReceipt,
    RunWindowStats,
} from '@ever-works/contracts';
import { AuthSessionGuard, CurrentUser } from '@src/auth';
import type { AuthenticatedUser } from '@src/auth/types/auth.types';
import { ScopeContextService } from '../scope';
import {
    ListRunsQueryDto,
    OpenRunsQueryDto,
    RunCalendarQueryDto,
    RunStatsQueryDto,
    RunsExportQueryDto,
    toRunLedgerFilters,
} from './dto/run-ledger.dto';

/**
 * The one response body for "no such run" AND "not your run", so the
 * receipt endpoint can never be used to learn that a run id exists.
 */
const RUN_NOT_FOUND_MESSAGE = 'Run not found.';

/** The part of the Express response a streamed file needs. */
type StreamingCsvResponse = {
    readonly destroyed: boolean;
    setHeader(name: string, value: string): void;
    write(chunk: string): unknown;
    end(): unknown;
    destroy(): unknown;
};

function isExportTooLarge(error: unknown): error is RunLedgerExportTooLargeError {
    return error instanceof Error && error.name === 'RunLedgerExportTooLargeError';
}

function exportRefusal(error: RunLedgerExportTooLargeError): RunLedgerExportRefusal {
    return {
        code: RUN_LEDGER_EXPORT_TOO_LARGE_CODE,
        reason: error.reason,
        limit: error.limit,
        actual: error.actual,
        message: error.message,
    };
}

function exportFileName({ firstDay, lastDay }: RunLedgerExport): string {
    const isOneDay = firstDay === lastDay;
    if (isOneDay) return `runs-${firstDay}.csv`;
    return `runs-${firstDay}-${lastDay}.csv`;
}

/**
 * Runs ledger + run receipt (AW-09) — read-only.
 *
 *   GET /api/runs                    one cursor page of runs for a window
 *   GET /api/runs/stats              the window's headline numbers
 *   GET /api/runs/calendar           days with runs (and failures) in a month
 *   GET /api/runs/open               runs going on now, whatever day they began
 *   GET /api/runs/export             the window's runs as one CSV file
 *   GET /api/runs/:runId/receipt     the itemised account of one run
 *
 * A calendar-shaped reader over the same `agent_runs` rows the Sessions
 * endpoints (`GET /api/agents/runs*`) serve; those keep their exact shape.
 *
 * Every read is scoped to `@CurrentUser()` plus the request's Organization
 * scope (`X-Scope-Slug`, resolved by `ScopeContextService`) inside the
 * repository. NOTHING here accepts a user, Organization or tenant id.
 *
 * Route order: the literal `stats`, `calendar`, `open` and `export` segments
 * are declared before `:runId/receipt`, so a literal never reaches
 * `ParseUUIDPipe`.
 */
@ApiTags('Runs')
@ApiBearerAuth('JWT-auth')
@Controller('api/runs')
@UseGuards(AuthSessionGuard)
export class RunsController {
    private readonly logger = new Logger(RunsController.name);

    constructor(
        private readonly ledger: RunLedgerService,
        private readonly receipts: RunReceiptService,
        @Optional() private readonly scopeContext?: ScopeContextService,
    ) {}

    @Get('stats')
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 120, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Headline numbers for one window of runs.',
        description:
            'Run count, success rate (completed ÷ terminal; null with no terminal run), error ' +
            'count, agent time, settled spend (null when no run in the window has a settled ' +
            'cost), token total and schedules that failed repeatedly. Same window and filters ' +
            'as GET /api/runs.',
    })
    @ApiResponse({ status: 200, description: 'Window statistics' })
    @ApiResponse({ status: 400, description: 'Invalid window or filter' })
    async stats(
        @CurrentUser() auth: AuthenticatedUser,
        @Query() query: RunStatsQueryDto,
    ): Promise<RunWindowStats> {
        return this.ledger.getStats(
            auth.userId,
            {
                granularity: query.granularity,
                date: query.date,
                windowDays: query.windowDays,
                timezone: query.timezone,
                filters: toRunLedgerFilters(query),
            },
            this.scopeContext?.getScope(),
        );
    }

    @Get('calendar')
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 60, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Days of one month that had runs, with how many failed.',
        description:
            'Days are calendar days in `timezone`. Only days with at least one run are listed.',
    })
    @ApiResponse({ status: 200, description: 'Calendar month' })
    @ApiResponse({ status: 400, description: 'Invalid month, timezone or filter' })
    async calendar(
        @CurrentUser() auth: AuthenticatedUser,
        @Query() query: RunCalendarQueryDto,
    ): Promise<RunCalendarMonth> {
        return this.ledger.getCalendar(
            auth.userId,
            { month: query.month, timezone: query.timezone, filters: toRunLedgerFilters(query) },
            this.scopeContext?.getScope(),
        );
    }

    @Get('open')
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 120, ttl: 60_000 } })
    @ApiOperation({
        summary: 'The runs going on now, newest first.',
        description:
            'Queued and running runs, and runs waiting for an answer from a person ' +
            '(`awaitingInput`), whatever day they began. `limit` defaults to 50, max 200; ' +
            '`total` counts the ones beyond it too.',
    })
    @ApiResponse({ status: 200, description: 'Runs going on now' })
    @ApiResponse({ status: 400, description: 'Invalid filter or limit' })
    async open(
        @CurrentUser() auth: AuthenticatedUser,
        @Query() query: OpenRunsQueryDto,
    ): Promise<OpenRunsPage> {
        return this.ledger.listOpenRuns(
            auth.userId,
            { filters: toRunLedgerFilters(query), limit: query.limit },
            this.scopeContext?.getScope(),
        );
    }

    @Get('export')
    @HttpCode(HttpStatus.OK)
    @Header('Cache-Control', 'no-store')
    @Throttle({ long: { limit: 10, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Download the runs of one window as a CSV file, newest first.',
        description:
            'Same window, filters and access as GET /api/runs, every page of it. A cost, a token ' +
            'count or a model that was not measured is an empty cell. Refused with 400 and code ' +
            '`runs.exportTooLarge`, before any byte is written, when more than 50,000 runs match ' +
            'or the window is longer than 92 days.',
    })
    @ApiResponse({ status: 200, description: 'CSV stream of runs' })
    @ApiResponse({ status: 400, description: 'Invalid window or filter, or too many runs' })
    async exportCsv(
        @CurrentUser() auth: AuthenticatedUser,
        @Res() res: StreamingCsvResponse,
        @Query() query: RunsExportQueryDto,
    ): Promise<void> {
        const file = await this.ledger
            .createExport(
                auth.userId,
                {
                    granularity: query.granularity,
                    date: query.date,
                    windowDays: query.windowDays,
                    timezone: query.timezone,
                    filters: toRunLedgerFilters(query),
                },
                this.scopeContext?.getScope(),
            )
            .catch((error: unknown) => {
                if (isExportTooLarge(error)) throw new BadRequestException(exportRefusal(error));
                throw error;
            });

        // The headers wait for the first batch: when that read fails, the
        // answer is still a normal error and not half a file.
        let started = false;
        const start = () => {
            if (started) return;
            started = true;
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="${exportFileName(file)}"`);
            res.write(runLedgerExportHeader());
        };

        try {
            for await (const rows of file.batches) {
                if (res.destroyed) return;
                start();
                res.write(rows.map(runLedgerExportLine).join(''));
            }
            start();
            res.end();
        } catch (error) {
            if (!started) throw error;
            this.logger.error('Runs export failed after its first rows were sent', error);
            // Cut the connection: an ended response would hand over a
            // shortened file as if it were complete.
            res.destroy();
        }
    }

    @Get()
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 120, ttl: 60_000 } })
    @ApiOperation({
        summary:
            'One page of runs for a Day, Week or Month window or the last 7, 30 or 90 days, newest first.',
        description:
            'The window is resolved server-side from granularity + date + timezone and clamped ' +
            'to 12 months back / 7 days forward (`window.clamped`). `limit` defaults to 50, max 200.',
    })
    @ApiResponse({ status: 200, description: 'Ledger page' })
    @ApiResponse({ status: 400, description: 'Invalid window, filter, limit or cursor' })
    async list(
        @CurrentUser() auth: AuthenticatedUser,
        @Query() query: ListRunsQueryDto,
    ): Promise<RunLedgerPage> {
        return this.ledger.listRuns(
            auth.userId,
            {
                granularity: query.granularity,
                date: query.date,
                windowDays: query.windowDays,
                timezone: query.timezone,
                filters: toRunLedgerFilters(query),
                limit: query.limit,
                cursor: query.cursor,
            },
            this.scopeContext?.getScope(),
        );
    }

    @Get(':runId/receipt')
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 120, ttl: 60_000 } })
    @ApiOperation({
        summary: 'The itemised receipt of one run.',
        description:
            'Ledger row, cost (settled total, metered usage lines, credits debited — the same ' +
            'figures the Costs dashboard reads), capture counts, files touched and Knowledge Base ' +
            'citations. A missing run and a run the caller cannot read return the same 404.',
    })
    @ApiResponse({ status: 200, description: 'Run receipt' })
    @ApiResponse({ status: 404, description: 'Run not found' })
    async receipt(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('runId', ParseUUIDPipe) runId: string,
    ): Promise<RunReceipt> {
        const receipt = await this.receipts.getReceipt(
            auth.userId,
            runId,
            this.scopeContext?.getScope(),
        );
        if (!receipt) {
            throw new NotFoundException(RUN_NOT_FOUND_MESSAGE);
        }
        return receipt;
    }
}
