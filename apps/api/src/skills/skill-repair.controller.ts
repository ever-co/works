import {
    Body,
    Controller,
    HttpCode,
    HttpStatus,
    Optional,
    Param,
    ParseUUIDPipe,
    Post,
    Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { SkillRepairService, type SkillRepairOutcome } from '@ever-works/agent/skills';
import { CurrentUser } from '../auth/decorators/user.decorator';
import {
    refuseMachinePrincipalAction,
    type MachinePrincipalRequest,
} from '../auth/machine-principal';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { ScopeContextService } from '../scope/scope-context.service';
import { RepairSkillDto, type SkillRepairDto } from './dto/skill-repair.dto';
import type { SkillReadinessDto } from './dto/skill-shelf.dto';
import { readinessDto, stateOrUnknown } from './skills.controller';

/**
 * Skills shelf: `POST /api/skills/:id/repair`.
 *
 * Someone else's Skill, or one of another workspace, is not found.
 */
@ApiTags('skills')
@Controller('api/skills')
export class SkillRepairController {
    constructor(
        private readonly repairs: SkillRepairService,
        @Optional() private readonly scopeContext?: ScopeContextService,
    ) {}

    @Post(':id/repair')
    @ApiOperation({
        summary:
            'Repair a Skill that no run can use: attach it, switch its bindings or itself on, check it again, or open one Task for an Agent. 409 when it is attached there or being repaired already, 422 when there is nothing an Agent could fix.',
    })
    @HttpCode(HttpStatus.ACCEPTED)
    @Throttle({ long: { limit: 10, ttl: 60_000 } })
    async repair(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
        @Body() body: RepairSkillDto,
        @Req() req?: MachinePrincipalRequest,
    ): Promise<SkillRepairDto> {
        if (body.action === 'delegate') {
            // The rule of `POST /api/tasks/:id/run`, which this action reaches by another way.
            refuseMachinePrincipalAction(
                auth,
                req,
                'ask an Agent to repair a Skill',
                'only a person starts such a run, in the app.',
            );
        }
        const outcome = await this.repairs.repair(
            auth.userId,
            id,
            {
                action: body.action,
                targetType: body.targetType,
                targetId: body.targetId,
                agentId: body.agentId,
                restart: body.restart,
            },
            this.scopeContext?.getScope(),
        );
        const { bindingId, unmutedCount, taskId, runId, runState } = outcome.change;
        return {
            action: body.action,
            bindingId,
            unmutedCount,
            taskId,
            runId,
            runState,
            readiness: readinessAfter(outcome),
        };
    }
}

function readinessAfter({ skill, change, openRepair }: SkillRepairOutcome): SkillReadinessDto {
    const readiness = { ...readinessDto(skill), openRepair };
    if (!change.isStale) return readiness;
    return { ...readiness, cardState: stateOrUnknown(skill), stale: true };
}
