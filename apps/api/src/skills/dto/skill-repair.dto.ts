import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsUUID, ValidateIf } from 'class-validator';
import {
    SKILL_REPAIR_ACTIONS,
    type SkillOpenRepair,
    type SkillRepairAction,
    type SkillRepairRunState,
} from '@ever-works/contracts';
import type { SkillBindingTargetType } from '@ever-works/agent/skills';
import { SKILL_BINDING_TARGET_TYPES } from './skill.dto';
import type { SkillReadinessDto } from './skill-shelf.dto';

function isAttach(body: RepairSkillDto): boolean {
    return body.action === 'attach';
}

function isAttachToOne(body: RepairSkillDto): boolean {
    return isAttach(body) && body.targetType !== 'tenant';
}

function isDelegate(body: RepairSkillDto): boolean {
    return body.action === 'delegate';
}

/** `POST /api/skills/:id/repair`. */
export class RepairSkillDto {
    @ApiProperty({ enum: SKILL_REPAIR_ACTIONS })
    @IsIn(SKILL_REPAIR_ACTIONS)
    action: SkillRepairAction;

    @ApiPropertyOptional({
        enum: SKILL_BINDING_TARGET_TYPES,
        description: 'Required for `attach`. `tenant` is the whole workspace.',
    })
    @ValidateIf(isAttach)
    @IsIn(SKILL_BINDING_TARGET_TYPES)
    targetType?: SkillBindingTargetType;

    @ApiPropertyOptional({ description: 'Required for `attach`, except to the whole workspace.' })
    @ValidateIf(isAttachToOne)
    @IsUUID()
    targetId?: string;

    @ApiPropertyOptional({ description: 'Required for `delegate`: the Agent that repairs it.' })
    @ValidateIf(isDelegate)
    @IsUUID()
    agentId?: string;

    @ApiPropertyOptional({
        default: false,
        description: '`delegate`: cancel the repair that is open and start a new one.',
    })
    @IsOptional()
    @IsBoolean()
    restart?: boolean;
}

/** What a Skill says about its own repair. */
export interface SkillOpenRepairDto {
    openRepair: SkillOpenRepair | null;
}

/** The answer of `POST /api/skills/:id/repair`. */
export interface SkillRepairDto {
    action: SkillRepairAction;
    /** `attach`: the new binding. */
    bindingId?: string;
    /** `unmute`: how many bindings were muted. */
    unmutedCount?: number;
    /** `delegate`: the Task, and how its run began. */
    taskId?: string;
    runId?: string | null;
    runState?: SkillRepairRunState;
    /** The Skill as it is after the repair. */
    readiness: SkillReadinessDto;
}
