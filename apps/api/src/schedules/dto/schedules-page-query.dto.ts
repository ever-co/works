import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
    IsBoolean,
    IsIn,
    IsInt,
    IsISO8601,
    IsOptional,
    IsString,
    IsUUID,
    Max,
    MaxLength,
    Min,
    ValidateIf,
} from 'class-validator';
import type {
    SCHEDULE_PAUSE_ALL_WORD,
    ScheduleBreakerScopeKind,
    ScheduleStatus,
} from '@ever-works/agent/schedules';
import { ScheduleQueryDto } from './schedules-query.dto';

const STATUSES = ['active', 'paused', 'disabled', 'error', 'ended'] as const;
const HEALTH = ['ok', 'never-runs'] as const;
const BREAKER_SCOPES: readonly ScheduleBreakerScopeKind[] = ['workspace', 'agent'];
/** Written out: importing the value would load the whole agent package with this file. */
const PAUSE_ALL_WORD: typeof SCHEDULE_PAUSE_ALL_WORD = 'PAUSE';

/**
 * The filters of the Schedules page, the same for its list and its calendar.
 * Extends the flat list's filters (so `sourceType`, `entityKind` and
 * `enabledOnly` mean exactly the same thing on every endpoint) with the
 * workspace filters. Validated by the
 * global ValidationPipe with `forbidNonWhitelisted`, so an unknown parameter
 * is a 400 rather than a silently ignored typo.
 *
 * There is deliberately no parameter naming a user, Organization or tenant:
 * scope comes from the session and the active workspace only.
 */
export class ScheduleWorkspaceQueryDto extends ScheduleQueryDto {
    @ApiPropertyOptional({ description: 'Only Schedules this Agent would run' })
    @IsOptional()
    @IsUUID()
    agentId?: string;

    @ApiPropertyOptional({ enum: STATUSES })
    @IsOptional()
    @IsIn(STATUSES)
    status?: ScheduleStatus;

    @ApiPropertyOptional({ enum: HEALTH })
    @IsOptional()
    @IsIn(HEALTH)
    health?: (typeof HEALTH)[number];

    @ApiPropertyOptional({
        type: Boolean,
        description:
            'When true, only Schedules that stopped without a person: after failures, because of the plan, or because their source could not be read',
    })
    @IsOptional()
    @Transform(({ value }) => {
        if (value === 'true') return true;
        if (value === 'false') return false;
        return value;
    })
    @IsBoolean()
    stoppedOnly?: boolean;

    @ApiPropertyOptional({ description: 'Matches the Schedule name, cadence and Agent name' })
    @IsOptional()
    @IsString()
    @MaxLength(120)
    @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
    q?: string;
}

/** Query for `GET /api/schedules/page`: the filters, and which page. */
export class SchedulePageQueryDto extends ScheduleWorkspaceQueryDto {
    @ApiPropertyOptional({ description: 'Opaque cursor from the previous page' })
    @IsOptional()
    @IsString()
    @MaxLength(512)
    cursor?: string;

    @ApiPropertyOptional({ minimum: 1, maximum: 50, default: 50 })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(50)
    limit?: number;
}

/** Query for `GET /api/schedules/calendar`: the same filters, and the window. */
export class ScheduleCalendarQueryDto extends ScheduleWorkspaceQueryDto {
    @ApiProperty({
        format: 'date-time',
        description: 'Start of the window, with its offset or Z. Midnight in your time zone.',
    })
    @IsISO8601({ strict: true, strictSeparator: true })
    from!: string;

    @ApiProperty({
        format: 'date-time',
        description: 'End of the window, not included. At most 92 days after `from`.',
    })
    @IsISO8601({ strict: true, strictSeparator: true })
    to!: string;
}

/**
 * Body of `POST /api/schedules/:id/run-now` (all optional). A Command
 * schedule on a computer (FL-13, FR-25) runs only with `confirm: true` —
 * without it the answer is 409 `confirmation_required`; every other source
 * ignores the field.
 */
export class RunScheduleNowDto {
    @ApiPropertyOptional({ type: Boolean })
    @IsOptional()
    @IsBoolean()
    confirm?: boolean;

    /**
     * A recurring Task only: run it even at its open-instance limit (409
     * `SCHEDULE_TOO_MANY_OPEN` without it). Every other source ignores the field.
     */
    @ApiPropertyOptional({
        type: Boolean,
        description:
            'A recurring Task only: run even at its open-instance limit (recurrenceMaxOpenInstances). Ignored by every other source.',
    })
    @IsOptional()
    @IsBoolean()
    force?: boolean;
}

/** Body of `POST /api/schedules/:id/pause`. */
export class PauseScheduleDto {
    @ApiPropertyOptional({
        type: Boolean,
        description:
            'Required for a Mission tick: pausing it pauses the whole Mission, which stops raising new Ideas.',
    })
    @IsOptional()
    @IsBoolean()
    acknowledgeMissionPause?: boolean;
}

/** Which schedules a pause of everything covers. */
export class ScheduleBreakerScopeDto {
    @ApiProperty({
        enum: BREAKER_SCOPES,
        description: 'The whole workspace, or the schedules of one agent with its heartbeat.',
    })
    @IsIn(BREAKER_SCOPES)
    scope!: ScheduleBreakerScopeKind;

    @ApiPropertyOptional({ format: 'uuid', description: 'Required for the scope `agent`.' })
    @ValidateIf((body: ScheduleBreakerScopeDto) => body.scope === 'agent')
    @IsUUID()
    agentId?: string;
}

/** Body of `POST /api/schedules/disable-all`. */
export class DisableAllSchedulesDto extends ScheduleBreakerScopeDto {
    @ApiPropertyOptional({
        enum: [PAUSE_ALL_WORD],
        description: 'The typed word. Required for the scope `workspace`.',
    })
    @IsOptional()
    @IsString()
    @MaxLength(16)
    confirm?: string;
}

export class ReassignScheduleDto {
    @ApiProperty({
        format: 'uuid',
        description:
            'The Agent that runs the schedule from now on. It must be yours and not archived.',
    })
    @IsUUID()
    agentId!: string;
}
