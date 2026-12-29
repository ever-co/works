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
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { SkillCaptureStatus } from '@ever-works/contracts';
import type { OwnershipScope } from '@ever-works/agent/database';
import { SkillCaptureService, type Skill } from '@ever-works/agent/skills';
import { CurrentUser } from '../auth/decorators/user.decorator';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { ScopeContextService } from '../scope/scope-context.service';
import { CaptureSkillFromRunDto } from './dto/skill.dto';

/**
 * Skills shelf: a Skill drafted from a finished run.
 *
 *   POST /api/skills/from-run          ask for the draft
 *   GET  /api/skills/from-run/:runId   where the draft of a run stands
 *   POST /api/skills/:id/accept        a person read it, runs may use it
 *
 * Someone else's run or Skill, or one of another workspace, is not found.
 * A draft is thrown away with `DELETE /api/skills/:id`, like any Skill.
 */
@ApiTags('skills')
@Controller('api/skills')
export class SkillCaptureController {
    constructor(
        private readonly capture: SkillCaptureService,
        @Optional() private readonly scopeContext?: ScopeContextService,
    ) {}

    @Post('from-run')
    @ApiOperation({
        summary:
            'Draft a Skill from a run that finished cleanly. Answers at once; the text is written in the background and waits for a review. A second request for the same run answers with the same Skill.',
    })
    @HttpCode(HttpStatus.ACCEPTED)
    @Throttle({ long: { limit: 10, ttl: 3_600_000 } })
    async start(
        @CurrentUser() auth: AuthenticatedUser,
        @Body() body: CaptureSkillFromRunDto,
    ): Promise<SkillCaptureStatus> {
        return this.capture.start(
            auth.userId,
            {
                runId: body.runId,
                ownerType: body.ownerType,
                ownerId: body.ownerId,
                title: body.title,
                emphasis: body.emphasis,
            },
            this.ownershipScope(),
        );
    }

    @Get('from-run/:runId')
    @ApiOperation({
        summary:
            'Where the Skill of a run stands: none, drafting, needs_review or accepted, and how the last attempt ended.',
    })
    @HttpCode(HttpStatus.OK)
    async status(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('runId', ParseUUIDPipe) runId: string,
    ): Promise<SkillCaptureStatus> {
        return this.capture.statusOf(auth.userId, runId, this.ownershipScope());
    }

    @Post(':id/accept')
    @ApiOperation({
        summary:
            'Accept a drafted Skill: from the next run on it is used wherever it is attached. 422 when it does not wait for a review or is still being written.',
    })
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 30, ttl: 60_000 } })
    async accept(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
    ): Promise<Skill> {
        return this.capture.accept(auth.userId, id, this.ownershipScope());
    }

    /** The request's active workspace, or `undefined` where no scope service is bound. */
    private ownershipScope(): OwnershipScope | undefined {
        return this.scopeContext?.getScope();
    }
}
