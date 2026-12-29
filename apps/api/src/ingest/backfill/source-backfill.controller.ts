import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { SourceBackfillResult, SourceBackfillSupport } from '@ever-works/contracts';
import { CurrentUser } from '../../auth/decorators/user.decorator';
import type { AuthenticatedUser } from '../../auth/types/auth.types';
import { SourceBackfillDto } from '../dto/source-backfill.dto';
import { SourceBackfillService } from './source-backfill.service';

/**
 * Older items from a connected source, for the current user's own connection only. `:source` is the
 * id of the connector, e.g. `jira-connector`.
 */
@ApiTags('ingest')
@Controller('api/ingest/sources/:source/backfill')
export class SourceBackfillController {
    constructor(private readonly backfills: SourceBackfillService) {}

    @Get()
    @ApiOperation({
        summary: 'Whether older items can be brought in from one of my connected sources.',
    })
    async support(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('source') source: string,
    ): Promise<SourceBackfillSupport> {
        return this.backfills.support(auth.userId, source);
    }

    @Post()
    @ApiOperation({
        summary:
            'Bring in older items from one of my connected sources (one bounded run; pass `nextCursor` back to go on).',
    })
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 30, ttl: 60_000 } })
    async run(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('source') source: string,
        @Body() dto: SourceBackfillDto,
    ): Promise<SourceBackfillResult> {
        return this.backfills.run(auth.userId, source, dto);
    }
}
