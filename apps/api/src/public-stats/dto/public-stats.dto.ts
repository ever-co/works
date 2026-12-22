import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * One set of counts. Five non-negative integers and nothing else: no id, no
 * name, no Organization or tenant, no per-Organization figure, no text.
 */
export class PublicStatsCountsDto {
    @ApiProperty({
        type: 'integer',
        minimum: 0,
        example: 1234,
        description: 'Agents that exist: every Agent that is not archived.',
    })
    agents!: number;

    @ApiProperty({
        type: 'integer',
        minimum: 0,
        example: 5,
        description: 'Distinct Agents with at least one run that is running right now.',
    })
    agentsRunning!: number;

    @ApiProperty({
        type: 'integer',
        minimum: 0,
        example: 7,
        description: 'Runs whose status is `running` right now (queued runs are not counted).',
    })
    runsRunning!: number;

    @ApiProperty({
        type: 'integer',
        minimum: 0,
        example: 98765,
        description:
            'Runs that have ever started. It only grows, except when run records are deleted.',
    })
    runsStarted!: number;

    @ApiProperty({
        type: 'integer',
        minimum: 0,
        example: 98700,
        description:
            'Runs that started and have ended (completed, failed or cancelled). It only grows, except when run records are deleted.',
    })
    runsFinished!: number;
}

/** The body of `GET /api/public/stats`. */
export class PublicStatsResponseDto {
    @ApiProperty({
        type: 'string',
        format: 'date-time',
        example: '2026-12-08T10:30:00.000Z',
        description:
            'When the running counts (`agentsRunning`, `runsRunning`) were read. The other three counts may be up to a minute older.',
    })
    computedAt!: string;

    @ApiProperty({
        type: PublicStatsCountsDto,
        description: 'The whole installation: every Organization and every personal account.',
    })
    all!: PublicStatsCountsDto;

    @ApiPropertyOptional({
        type: PublicStatsCountsDto,
        description:
            "The operator's own Organizations only (`EVER_PUBLIC_STATS_OWN_ORGANIZATION_IDS`). Absent when none is configured.",
    })
    own?: PublicStatsCountsDto;
}
