import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Optional,
    Param,
    ParseUUIDPipe,
    Post,
    Query,
    ServiceUnavailableException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/decorators/user.decorator';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { ScopeContextService } from '../scope';
import {
    ScheduleBreakerService,
    ScheduleControlService,
    ScheduleOccurrenceService,
    SchedulesService,
} from '@ever-works/agent/schedules';
import type {
    ScheduleBreakerScope,
    ScheduleBulkPause,
    ScheduleBulkPauseResult,
    ScheduleBulkUndoResult,
    ScheduleCalendar,
    ScheduleDuplicateResult,
    ScheduleHealthSummary,
    ScheduleOwnerType,
    SchedulePage,
    SchedulePageFilters,
    SchedulePausePreview,
    ScheduleRunNowResult,
    ScheduleSourceType,
    ScheduleView,
} from '@ever-works/agent/schedules';
import { ScheduleQueryDto } from './dto/schedules-query.dto';
import {
    DisableAllSchedulesDto,
    PauseScheduleDto,
    ReassignScheduleDto,
    RunScheduleNowDto,
    ScheduleBreakerScopeDto,
    ScheduleCalendarQueryDto,
    SchedulePageQueryDto,
    ScheduleWorkspaceQueryDto,
} from './dto/schedules-page-query.dto';
import { ParseScheduleIdPipe } from './pipes/parse-schedule-id.pipe';

/**
 * Schedules ("Cadence") — read-only aggregation endpoint (spec §4.1).
 *
 * `GET /api/schedules` returns the caller's unified schedule read-model:
 * one `ScheduleView` per recurring Task / Agent heartbeat / Work schedule
 * / Mission tick / source-validation check / data-sync poll, sorted by
 * next run. Auth-guarded by the global `AuthSessionGuard`; scope-aware
 * via the request-scoped `ScopeContextService` (personal scope filters
 * `organizationId IS NULL`). There is no cross-user path — every source
 * query filters by `userId`, so isolation is structural (404-never-403).
 *
 * Schedules workspace: the paged read, the health dry run and the row
 * controls. Literal segments (`page`, `calendar`, `health`, `disable-all`, `bulk`) are declared before the
 * `:id` routes, and a schedule id is validated by `ParseScheduleIdPipe`,
 * never `ParseUUIDPipe` — it is `${sourceType}:${ownerId}`.
 */
@ApiTags('Schedules')
@ApiBearerAuth('JWT-auth')
@Controller('api/schedules')
export class SchedulesController {
    constructor(
        private readonly schedulesService: SchedulesService,
        private readonly scopeContext: ScopeContextService,
        // Schedules workspace controls. Appended LAST + @Optional() so the
        // positional construction in the existing spec keeps compiling; a
        // module graph without it answers 503 on the control routes only.
        @Optional() private readonly controls?: ScheduleControlService,
        @Optional() private readonly occurrences?: ScheduleOccurrenceService,
        @Optional() private readonly breaker?: ScheduleBreakerService,
    ) {}

    @Get()
    @ApiOperation({
        summary: "List the current user's schedules",
        description:
            'Read-only aggregation of every scheduled source the user owns (recurring tasks, agent heartbeats, work schedules, mission ticks, source-validation, data-sync, inbound triggers), sorted by next run ascending (nulls last).',
    })
    @ApiResponse({ status: 200, description: 'Unified schedule read-model' })
    async list(
        @CurrentUser() auth: AuthenticatedUser,
        @Query() query: ScheduleQueryDto,
    ): Promise<ScheduleView[]> {
        const filters: {
            sourceType?: ScheduleSourceType;
            ownerType?: ScheduleOwnerType;
            enabledOnly?: boolean;
            nodeId?: string;
        } = {};
        if (query.sourceType) {
            filters.sourceType = query.sourceType;
        }
        if (query.node) {
            // Schedules on computers (FL-13): `?node=<id>`.
            filters.nodeId = query.node;
        }
        if (query.entityKind) {
            filters.ownerType = query.entityKind;
        }
        if (query.enabledOnly) {
            filters.enabledOnly = true;
        }

        return this.schedulesService.getSchedules(
            {
                userId: auth.userId,
                organizationId: this.scopeContext.getOrganizationId(),
            },
            filters,
        );
    }

    @Get('page')
    @ApiOperation({
        summary: 'One page of the workspace Schedules list',
        description:
            'The same projection as GET /api/schedules, paged 50 at a time with an opaque cursor, filterable by source, owner kind, agent, status, health, text and whether it stopped without a person. Carries per-source counts, the unfiltered total and the sources whose query failed.',
    })
    @ApiResponse({ status: 200, description: 'One page of schedules' })
    async page(
        @CurrentUser() auth: AuthenticatedUser,
        @Query() query: SchedulePageQueryDto,
    ): Promise<SchedulePage> {
        return this.schedulesService.getPage(
            { userId: auth.userId, organizationId: this.scopeContext.getOrganizationId() },
            pageFilters(query),
            query.cursor ?? null,
            query.limit,
        );
    }

    @Get('calendar')
    @ApiOperation({
        summary: 'When the schedules run inside a window, and whether they did',
        description:
            'Every time of every matching schedule between `from` and `to`: upcoming, paused, running, ran, failed, did-not-run or unknown. A time is did-not-run only when its source would have left a record; everything else without one is unknown. At most 500 times per schedule and 2,000 per answer, the rare schedules first; `truncated` names the ones that did not fit. 400 codes: CALENDAR_RANGE_TOO_WIDE (more than 92 days), CALENDAR_RANGE_INVALID. Takes the filters of GET /api/schedules/page.',
    })
    @ApiResponse({ status: 200, description: 'The times inside the window' })
    async calendar(
        @CurrentUser() auth: AuthenticatedUser,
        @Query() query: ScheduleCalendarQueryDto,
    ): Promise<ScheduleCalendar> {
        if (!this.occurrences) {
            throw new ServiceUnavailableException('The calendar is not available here.');
        }
        return this.occurrences.getCalendar(
            { userId: auth.userId, organizationId: this.scopeContext.getOrganizationId() },
            { from: new Date(query.from), to: new Date(query.to) },
            pageFilters(query),
        );
    }

    @Get('health')
    @ApiOperation({
        summary: 'Schedules that will never run — a dry run',
        description:
            'Counts every Schedule that cannot fire and lists up to 200 of them with the exact before / after a repair would use. Side-effect free.',
    })
    @ApiResponse({ status: 200, description: 'Health summary' })
    async health(@CurrentUser() auth: AuthenticatedUser): Promise<ScheduleHealthSummary> {
        return this.schedulesService.getHealthSummary({
            userId: auth.userId,
            organizationId: this.scopeContext.getOrganizationId(),
        });
    }

    @Get('disable-all/preview')
    @ApiOperation({
        summary: 'What pausing every schedule would do',
        description:
            'Counts the schedules a pause of the workspace, or of one agent, would cover, the missions among them, those it leaves on, and the runs that are going on and would not be stopped. Writes nothing.',
    })
    async previewDisableAll(
        @CurrentUser() auth: AuthenticatedUser,
        @Query() query: ScheduleBreakerScopeDto,
    ): Promise<SchedulePausePreview> {
        return this.requireBreaker().preview(this.context(auth), breakerScope(query));
    }

    @Post('disable-all')
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 5, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Pause every schedule of the workspace or of one agent',
        description:
            'Pauses and never deletes. The workspace needs confirm="PAUSE" (400 SCHEDULE_CONFIRMATION_REQUIRED otherwise). Only schedules you may pause are touched. More than 500 answers 409 SCHEDULE_SCOPE_TOO_LARGE before anything is written, none at all 409 SCHEDULE_NOTHING_TO_PAUSE. Runs that are going on are not stopped. Can be undone for 15 minutes.',
    })
    async disableAll(
        @CurrentUser() auth: AuthenticatedUser,
        @Body() body: DisableAllSchedulesDto,
    ): Promise<ScheduleBulkPauseResult> {
        return this.requireBreaker().pauseAll(this.context(auth), breakerScope(body), {
            confirm: body.confirm,
        });
    }

    @Get('bulk/latest')
    @ApiOperation({
        summary: 'The newest pause of many schedules that can still be undone',
        description: 'Yours, in this workspace. `batch` is null when there is none.',
    })
    async latestBulkPause(
        @CurrentUser() auth: AuthenticatedUser,
    ): Promise<{ batch: ScheduleBulkPause | null }> {
        const batch = await this.requireBreaker().latest(this.context(auth));
        return { batch };
    }

    @Post('bulk/:bulkActionId/undo')
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 5, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Undo a pause of many schedules',
        description:
            'Resumes exactly the schedules that pause stopped, for 15 minutes (409 UNDO_WINDOW_CLOSED after that, 409 ALREADY_UNDONE the second time). A schedule somebody changed since is left alone and counted in skippedReasons.',
    })
    async undoBulkPause(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('bulkActionId', ParseUUIDPipe) bulkActionId: string,
    ): Promise<ScheduleBulkUndoResult> {
        return this.requireBreaker().undo(this.context(auth), bulkActionId);
    }

    @Post(':id/run-now')
    @HttpCode(HttpStatus.ACCEPTED)
    @Throttle({ long: { limit: 10, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Run a schedule now, out of band',
        description:
            'Dispatches one fire immediately without moving the next scheduled fire. A recurring task or heartbeat returns the run ids; a mission tick raises ideas and returns the mission link instead. The content update of a Work goes on in the Work (`kind: work-update`), and a data sync answers how it went (`kind: data-sync`). 409 codes: SCHEDULE_ALREADY_RUNNING, SCHEDULE_NO_AGENT, SCHEDULE_OWNER_ARCHIVED, SCHEDULE_CONTROL_UNAVAILABLE, SCHEDULE_TOO_MANY_OPEN (a recurring task at its open-instance limit; `force: true` runs it anyway). 404 for a schedule that is not yours.',
    })
    async runNow(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseScheduleIdPipe) id: string,
        @Body() body: RunScheduleNowDto,
    ): Promise<ScheduleRunNowResult> {
        // `force` is only passed when set, so every other run-now is the call it always was.
        return this.requireControls().runNow(this.context(auth), id, {
            confirm: body?.confirm === true,
            ...(body?.force === true ? { force: true } : {}),
        });
    }

    @Post(':id/pause')
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 30, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Pause a schedule, keeping its cadence',
        description:
            'Pauses without deleting anything. A mission tick requires acknowledgeMissionPause=true (409 MISSION_PAUSE_NOT_ACKNOWLEDGED otherwise), because it pauses the whole mission. The content update of a Work pauses for whoever may change that Work. Returns the refreshed row.',
    })
    async pause(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseScheduleIdPipe) id: string,
        @Body() body: PauseScheduleDto,
    ): Promise<ScheduleView> {
        return this.requireControls().pause(this.context(auth), id, {
            acknowledgeMissionPause: body?.acknowledgeMissionPause === true,
        });
    }

    @Post(':id/resume')
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 30, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Resume a paused schedule',
        description:
            'Restores firing with the cadence it had. Fires missed while paused are not replayed. Returns the refreshed row.',
    })
    async resume(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseScheduleIdPipe) id: string,
    ): Promise<ScheduleView> {
        return this.requireControls().resume(this.context(auth), id);
    }

    @Post(':id/duplicate')
    @Throttle({ long: { limit: 30, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Copy a recurring task schedule',
        description:
            'Copies the instructions, the cadence, the options and the assignees, not the run history. The copy has the same name with "(copy)" at the end and starts paused. Only a recurring task can be copied (409 SCHEDULE_NOT_DUPLICABLE otherwise). 404 for a schedule that is not yours.',
    })
    async duplicate(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseScheduleIdPipe) id: string,
    ): Promise<ScheduleDuplicateResult> {
        return this.requireControls().duplicate(this.context(auth), id);
    }

    @Post(':id/reassign')
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 30, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Hand a recurring task schedule to another agent',
        description:
            'The agent replaces every agent the schedule had. The instructions, the cadence, the options and the next fire stay. Only a recurring task can be reassigned (409 SCHEDULE_NOT_REASSIGNABLE otherwise). 409 AGENT_ARCHIVED for an archived agent, 404 for a schedule or an agent that is not yours. Returns the refreshed row.',
    })
    async reassign(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseScheduleIdPipe) id: string,
        @Body() body: ReassignScheduleDto,
    ): Promise<ScheduleView> {
        return this.requireControls().reassign(this.context(auth), id, body.agentId);
    }

    private context(auth: AuthenticatedUser) {
        const scope = this.scopeContext.getScope();
        return {
            userId: auth.userId,
            tenantId: scope?.tenantId ?? null,
            organizationId: scope?.organizationId ?? null,
        };
    }

    private requireControls(): ScheduleControlService {
        if (!this.controls) {
            throw new ServiceUnavailableException('Schedule controls are not available.');
        }
        return this.controls;
    }

    private requireBreaker(): ScheduleBreakerService {
        if (!this.breaker) {
            throw new ServiceUnavailableException('Pausing every schedule is not available.');
        }
        return this.breaker;
    }
}

function breakerScope(dto: ScheduleBreakerScopeDto): ScheduleBreakerScope {
    if (dto.scope === 'agent') return { scope: 'agent', agentId: dto.agentId };
    return { scope: 'workspace' };
}

function pageFilters(query: ScheduleWorkspaceQueryDto): SchedulePageFilters {
    const filters: SchedulePageFilters = {};
    if (query.sourceType) filters.sourceType = query.sourceType;
    if (query.entityKind) filters.ownerType = query.entityKind;
    if (query.enabledOnly) filters.enabledOnly = true;
    if (query.agentId) filters.agentId = query.agentId;
    if (query.status) filters.status = query.status;
    if (query.health) filters.health = query.health;
    if (query.stoppedOnly) filters.stoppedOnly = true;
    if (query.q) filters.q = query.q;
    if (query.node) filters.nodeId = query.node;
    return filters;
}
