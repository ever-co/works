import {
    Body,
    Controller,
    Get,
    Header,
    HttpCode,
    HttpStatus,
    Optional,
    Post,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { OwnershipScope } from '@ever-works/agent/database';
import { CurrentUser } from '../auth/decorators/user.decorator';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { ScopeContextService } from '../scope';
import { ChecklistResponseDto, SkipMilestoneDto } from './dto/onboarding-checklist.dto';
import { OnboardingChecklistService } from './onboarding-checklist.service';

const READ_LIMIT = { long: { limit: 60, ttl: 60_000 } };
const WRITE_LIMIT = { long: { limit: 20, ttl: 60_000 } };

/**
 * AW-20 P2: the first-hour checklist of the signed-in person in the active
 * workspace scope.
 *
 * ```
 * GET  /api/onboarding/checklist           how far they got
 * POST /api/onboarding/checklist/skip      "not for me"
 * POST /api/onboarding/checklist/unskip    take that back
 * POST /api/onboarding/checklist/hide      put the card away
 * POST /api/onboarding/checklist/show      bring it back
 * POST /api/onboarding/checklist/dismiss   finished with it
 * ```
 *
 * No route can mark a milestone done, and nothing in the product waits for one.
 */
@ApiTags('onboarding')
@Controller('api/onboarding/checklist')
export class OnboardingChecklistController {
    constructor(
        private readonly checklist: OnboardingChecklistService,
        @Optional() private readonly scopeContext?: ScopeContextService,
    ) {}

    @Get()
    @ApiOperation({
        summary:
            'The five first-hour milestones, worked out from what the person really did. Created on the first read and served again for up to 60 seconds.',
    })
    @ApiOkResponse({ type: ChecklistResponseDto })
    @HttpCode(HttpStatus.OK)
    @Header('Cache-Control', 'private, no-store')
    @Throttle(READ_LIMIT)
    async read(@CurrentUser() auth: AuthenticatedUser): Promise<ChecklistResponseDto> {
        return this.checklist.read(auth.userId, this.scope());
    }

    @Post('skip')
    @ApiOperation({
        summary: 'Take a milestone out of the count ("not for me"). A done one stays done.',
    })
    @ApiOkResponse({ type: ChecklistResponseDto })
    @HttpCode(HttpStatus.OK)
    @Throttle(WRITE_LIMIT)
    async skip(
        @CurrentUser() auth: AuthenticatedUser,
        @Body() body: SkipMilestoneDto,
    ): Promise<ChecklistResponseDto> {
        return this.checklist.skip(auth.userId, this.scope(), body.milestone);
    }

    @Post('unskip')
    @ApiOperation({ summary: 'Count a skipped milestone again, and check it right away.' })
    @ApiOkResponse({ type: ChecklistResponseDto })
    @HttpCode(HttpStatus.OK)
    @Throttle(WRITE_LIMIT)
    async unskip(
        @CurrentUser() auth: AuthenticatedUser,
        @Body() body: SkipMilestoneDto,
    ): Promise<ChecklistResponseDto> {
        return this.checklist.unskip(auth.userId, this.scope(), body.milestone);
    }

    @Post('hide')
    @ApiOperation({ summary: 'Hide the checklist. Nothing is lost: "show" brings it back.' })
    @ApiOkResponse({ type: ChecklistResponseDto })
    @HttpCode(HttpStatus.OK)
    @Throttle(WRITE_LIMIT)
    async hide(@CurrentUser() auth: AuthenticatedUser): Promise<ChecklistResponseDto> {
        return this.checklist.hide(auth.userId, this.scope());
    }

    @Post('show')
    @ApiOperation({ summary: 'Bring back a hidden or dismissed checklist.' })
    @ApiOkResponse({ type: ChecklistResponseDto })
    @HttpCode(HttpStatus.OK)
    @Throttle(WRITE_LIMIT)
    async show(@CurrentUser() auth: AuthenticatedUser): Promise<ChecklistResponseDto> {
        return this.checklist.show(auth.userId, this.scope());
    }

    @Post('dismiss')
    @ApiOperation({ summary: 'Put away the completed checklist.' })
    @ApiOkResponse({ type: ChecklistResponseDto })
    @HttpCode(HttpStatus.OK)
    @Throttle(WRITE_LIMIT)
    async dismiss(@CurrentUser() auth: AuthenticatedUser): Promise<ChecklistResponseDto> {
        return this.checklist.dismiss(auth.userId, this.scope());
    }

    private scope(): OwnershipScope {
        const scope = this.scopeContext?.getScope();
        return {
            tenantId: scope?.tenantId ?? null,
            organizationId: scope?.organizationId ?? null,
        };
    }
}
