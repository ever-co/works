import {
    BadRequestException,
    Body,
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Logger,
    Post,
    Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
    FeedAwaySummaryService,
    FeedInvalidCursorError,
    FeedReadStateService,
    FeedService,
    FeedTooManyAgentsError,
} from '@ever-works/agent/activity-log';
import type {
    FeedActorsDto,
    FeedAwaySummaryResponseDto,
    FeedPageDto,
    FeedSeenDto as FeedSeenResponseDto,
} from '@ever-works/contracts';
import { CurrentUser } from '../auth/decorators/user.decorator';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { ScopeContextService } from '../scope/scope-context.service';
import { FeedActorsQueryDto } from './dto/feed-actors-query.dto';
import { FeedQueryDto } from './dto/feed-query.dto';
import { FeedSeenDto } from './dto/feed-seen.dto';

/**
 * Live Feed — the narrated, filterable view of the caller's activity log.
 *
 * Read-only over the same `activity_log` rows the Activity page lists, and
 * registered in the same module: one store, one module. Nothing here writes
 * an activity record, so opening the feed, changing its filters or marking it
 * as seen never shows up in the feed itself. The only thing written is the
 * caller's own reading mark.
 *
 * **Security — no caller-supplied subject.** There is no user id and no
 * organization id parameter. The owner is the authenticated session
 * (`@CurrentUser()`) and the scope is the request scope context, which only
 * an explicit `X-Scope-Slug` header or an `/api/<slug>/…` path can select
 * (see `DigestController` for the same posture). A request can therefore
 * never read another user's feed, and a record outside the caller's scope is
 * simply absent — indistinguishable from one that does not exist.
 *
 * Authentication is the global `AuthSessionGuard`, as on every sibling
 * controller in this module.
 */
@ApiTags('Live Feed')
@ApiBearerAuth('JWT-auth')
@Controller('api/feed')
export class FeedController {
    private readonly logger = new Logger(FeedController.name);

    constructor(
        private readonly feed: FeedService,
        private readonly scopeContext: ScopeContextService,
        private readonly readState: FeedReadStateService,
        private readonly awaySummary: FeedAwaySummaryService,
    ) {}

    @Get()
    @Throttle({ long: { limit: 120, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Read one page of the Live Feed',
        description:
            'Newest first, keyset-paged. Each entry is an existing activity record with its actor, a narration key plus sanitized params, its feed kind and the thing it points at. Filter by agent (at most 20), by kind, or to only what failed. The first page also says how far the caller has seen the feed and how many entries are newer.',
    })
    @ApiResponse({
        status: 200,
        description: 'A page of feed entries and the cursor for the next older page.',
    })
    @ApiResponse({ status: 400, description: '`invalid-cursor` or `too-many-agents`.' })
    @ApiResponse({ status: 401, description: 'No session.' })
    async getPage(
        @CurrentUser() auth: AuthenticatedUser,
        @Query() query: FeedQueryDto,
    ): Promise<FeedPageDto> {
        try {
            const [page, seen] = await Promise.all([
                this.feed.getPage(auth.userId, this.scopeContext.getScope(), {
                    agentIds: query.agentIds,
                    kinds: query.kinds,
                    failedOnly: query.failedOnly === 'true' || query.failedOnly === '1',
                    cursor: query.cursor,
                    limit: query.limit,
                    window: query.window,
                }),
                query.cursor ? undefined : this.readSeen(auth.userId),
            ]);
            return { ...page, ...seen };
        } catch (error) {
            if (error instanceof FeedInvalidCursorError) {
                throw new BadRequestException({ error: error.code, message: error.message });
            }
            if (error instanceof FeedTooManyAgentsError) {
                throw new BadRequestException({
                    error: error.code,
                    max: error.max,
                    message: error.message,
                });
            }
            throw error;
        }
    }

    @Get('actors')
    @Throttle({ long: { limit: 60, ttl: 60_000 } })
    @ApiOperation({
        summary: 'List the agents the Live Feed can be filtered by',
        description:
            'Every agent in the active scope, plus any agent with activity in the window, ordered by how much they did in that window.',
    })
    @ApiResponse({ status: 200, description: 'The agent roster with per-agent entry counts.' })
    @ApiResponse({ status: 401, description: 'No session.' })
    async getActors(
        @CurrentUser() auth: AuthenticatedUser,
        @Query() query: FeedActorsQueryDto,
    ): Promise<FeedActorsDto> {
        return this.feed.getActors(auth.userId, this.scopeContext.getScope(), query.windowHours);
    }

    @Get('unseen')
    @Throttle({ long: { limit: 120, ttl: 60_000 } })
    @ApiOperation({
        summary: 'How many Live Feed entries the caller has not seen yet',
        description:
            'Counts entries of the active scope newer than the caller’s mark, without what the caller did themself, up to 1,000. 0 for a caller who never opened the feed.',
    })
    @ApiResponse({ status: 200, description: 'The unseen count and where “new” begins.' })
    @ApiResponse({ status: 401, description: 'No session.' })
    async getUnseen(@CurrentUser() auth: AuthenticatedUser): Promise<FeedSeenResponseDto> {
        return this.readState.getSeen(auth.userId, this.scopeContext.getScope());
    }

    @Post('seen')
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 60, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Mark the Live Feed as seen up to an entry or a moment',
        description:
            'The mark only moves forward: an older point, or a record the caller cannot see, succeeds and changes nothing.',
    })
    @ApiResponse({ status: 200, description: 'The unseen count and mark after the request.' })
    @ApiResponse({ status: 400, description: 'Neither an entry id nor an ISO 8601 moment.' })
    @ApiResponse({ status: 401, description: 'No session.' })
    async markSeen(
        @CurrentUser() auth: AuthenticatedUser,
        @Body() body: FeedSeenDto,
    ): Promise<FeedSeenResponseDto> {
        return this.readState.markSeen(auth.userId, this.scopeContext.getScope(), {
            upToActivityId: body.upToActivityId,
            upToCreatedAt: body.upToCreatedAt,
        });
    }

    @Get('away-summary')
    @Throttle({ long: { limit: 20, ttl: 60_000 } })
    @ApiOperation({
        summary: 'What happened while the caller was away',
        description:
            'Answers `none` unless the caller was away for at least 30 minutes and something unseen happened since. Counts at most the newest 1,000 entries of at most the last 7 days. `failed` when the counts could not be made within 3 seconds.',
    })
    @ApiResponse({ status: 200, description: '`none`, `ready` with the counts, or `failed`.' })
    @ApiResponse({ status: 401, description: 'No session.' })
    async getAwaySummary(
        @CurrentUser() auth: AuthenticatedUser,
    ): Promise<FeedAwaySummaryResponseDto> {
        return this.awaySummary.getSummary(auth.userId, this.scopeContext.getScope());
    }

    @Post('away-summary/dismiss')
    @HttpCode(HttpStatus.NO_CONTENT)
    @Throttle({ long: { limit: 30, ttl: 60_000 } })
    @ApiOperation({ summary: 'Close the away summary until the next absence' })
    @ApiResponse({ status: 204, description: 'Closed. Nothing is marked as seen by this.' })
    @ApiResponse({ status: 401, description: 'No session.' })
    async dismissAwaySummary(@CurrentUser() auth: AuthenticatedUser): Promise<void> {
        await this.readState.dismissAwaySummary(auth.userId, this.scopeContext.getScope());
    }

    /** The feed is worth more than its mark: without one the page is served as it always was. */
    private async readSeen(userId: string): Promise<FeedSeenResponseDto | undefined> {
        try {
            return await this.readState.getSeen(userId, this.scopeContext.getScope());
        } catch (error) {
            this.logger.warn(`Feed served without its seen mark: ${String(error)}`);
            return undefined;
        }
    }
}
