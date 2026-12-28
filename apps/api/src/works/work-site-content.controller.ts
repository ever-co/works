import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Logger,
    Param,
    ParseUUIDPipe,
    Put,
    UseGuards,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
    ApiBadRequestResponse,
    ApiBearerAuth,
    ApiConflictResponse,
    ApiForbiddenResponse,
    ApiNotFoundResponse,
    ApiOkResponse,
    ApiOperation,
    ApiParam,
    ApiTags,
    ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ActivityLogService } from '@ever-works/agent/activity-log';
import { ActivityActionType, ActivityStatus } from '@ever-works/agent/entities';
import { WorkSiteContentService, type SavedWorkSiteContent } from '@ever-works/agent/services';
import type {
    SaveWorkSiteContentResponse,
    WorkSiteContentResponse,
} from '@ever-works/contracts/api';
import { AuthSessionGuard, CurrentUser } from '../auth';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { DataRepositoryChangedEvent } from '../data-sync/data-repository-changed.event';
import { SaveWorkSiteContentDto } from './dto/save-work-site-content.dto';

function activitySummary({ response }: SavedWorkSiteContent): string {
    if (response.pullRequest) {
        return `Proposed a home page change in pull request #${response.pullRequest.number}`;
    }
    return 'Updated the home page copy';
}

/** The home page copy of a blog, website, landing page or knowledge base. */
@ApiTags('Works')
@ApiBearerAuth('JWT-auth')
@Controller('api/works/:id/site-content')
@UseGuards(AuthSessionGuard)
export class WorkSiteContentController {
    private readonly logger = new Logger(WorkSiteContentController.name);

    constructor(
        private readonly siteContent: WorkSiteContentService,
        private readonly activityLog: ActivityLogService,
        private readonly events: EventEmitter2,
    ) {}

    @Get()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Read the home page copy of a Work',
        description:
            'Answers the texts of the home page and the About page of a blog, website, landing page or knowledge base, ' +
            'and the `version` a save sends back. `content` is null while nothing was generated yet.',
    })
    @ApiParam({ name: 'id', format: 'uuid', description: 'Work ID' })
    @ApiOkResponse({ description: '{ status, kind, content, version }' })
    @ApiNotFoundResponse({ description: 'No such Work, or a kind without a home page copy.' })
    @ApiUnprocessableEntityResponse({
        description: '`site.yml` in the data repository is not valid YAML any more.',
    })
    async read(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
    ): Promise<WorkSiteContentResponse> {
        return this.siteContent.getSiteContent(id, auth.userId);
    }

    @Put()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Save the home page copy of a Work',
        description:
            'Commits the changed copy to the data repository and has a live site rebuilt from it, or opens a pull ' +
            'request with `createPullRequest`. Needs the editor role.',
    })
    @ApiParam({ name: 'id', format: 'uuid', description: 'Work ID' })
    @ApiOkResponse({ description: '{ status, kind, content, version, changed, pullRequest }' })
    @ApiBadRequestResponse({
        description: 'SITE_CONTENT_INVALID: a text is missing or too long. `field` names it.',
    })
    @ApiForbiddenResponse({ description: 'The editor role is needed.' })
    @ApiConflictResponse({
        description:
            'SITE_CONTENT_CHANGED: the copy changed after it was read. SITE_CONTENT_NOT_GENERATED: there is none yet. ' +
            'SITE_CONTENT_PULL_REQUEST_WITHHELD: the checks of the Work did not pass.',
    })
    async save(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
        @Body() body: SaveWorkSiteContentDto,
    ): Promise<SaveWorkSiteContentResponse> {
        const saved = await this.siteContent.saveSiteContent(id, auth.userId, body);
        if (saved.response.changed) {
            this.logActivity(id, auth.userId, saved);
        }
        if (saved.commit) {
            this.announce(id, saved.commit);
        }
        return saved.response;
    }

    private logActivity(workId: string, userId: string, saved: SavedWorkSiteContent): void {
        this.activityLog
            .log({
                userId,
                workId,
                actionType: ActivityActionType.SETTINGS_UPDATED,
                action: 'site_content.updated',
                status: ActivityStatus.COMPLETED,
                summary: activitySummary(saved),
                details: {
                    parts: saved.changedParts,
                    pullRequestUrl: saved.response.pullRequest?.url ?? null,
                },
            })
            .catch(() => {});
    }

    /**
     * Asks for the rebuild of a live site at once. A push webhook or the next poll says the same
     * later, and one data commit is built once; a Work with neither would wait for its next deploy.
     */
    private announce(workId: string, commit: string): void {
        try {
            this.events.emit(
                DataRepositoryChangedEvent.EVENT_NAME,
                new DataRepositoryChangedEvent(workId, commit),
            );
        } catch (error) {
            this.logger.warn(
                `Could not announce the new home page copy of work ${workId}: ${
                    error instanceof Error ? error.message : String(error)
                }`,
            );
        }
    }
}
