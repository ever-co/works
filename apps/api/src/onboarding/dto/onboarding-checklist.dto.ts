import { ApiExtraModels, ApiProperty, getSchemaPath } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import {
    MILESTONE_STATUSES,
    ONBOARDING_MILESTONES,
    type ChecklistContext,
    type ChecklistResponse,
    type MilestoneRecord,
    type MilestoneStatus,
    type OnboardingMilestoneKey,
} from '@ever-works/contracts/api';

const MILESTONE_KEYS: readonly string[] = ONBOARDING_MILESTONES;

/** AW-20: which milestone to skip, or to bring back. */
export class SkipMilestoneDto {
    @ApiProperty({ enum: MILESTONE_KEYS })
    @IsIn(MILESTONE_KEYS)
    milestone!: OnboardingMilestoneKey;
}

export class MilestoneRecordDto implements MilestoneRecord {
    @ApiProperty({ enum: MILESTONE_STATUSES })
    status!: MilestoneStatus;

    @ApiProperty({ required: false, nullable: true, type: String, format: 'date-time' })
    completedAt?: string | null;

    @ApiProperty({
        required: false,
        nullable: true,
        type: String,
        description: 'What satisfied it: connection, roster, task, run, approval or schedule.',
    })
    evidenceKind?: string | null;

    @ApiProperty({ required: false, nullable: true, type: String })
    evidenceId?: string | null;

    @ApiProperty({
        required: false,
        description: 'True when the platform could not check this milestone. It stays pending.',
    })
    unknown?: boolean;
}

export class ChecklistContextDto implements ChecklistContext {
    @ApiProperty({ nullable: true, type: Number })
    openDecisions!: number | null;

    @ApiProperty({ nullable: true, type: Number })
    rosterAgentCount!: number | null;

    @ApiProperty()
    hasProvider!: boolean;

    @ApiProperty({ nullable: true, type: String, format: 'date-time' })
    providerCheckedAt!: string | null;

    @ApiProperty()
    canCreateAgents!: boolean;
}

@ApiExtraModels(MilestoneRecordDto)
export class ChecklistResponseDto implements ChecklistResponse {
    @ApiProperty({
        type: 'object',
        additionalProperties: { $ref: getSchemaPath(MilestoneRecordDto) },
        description: 'One record per milestone key.',
    })
    milestones!: Record<OnboardingMilestoneKey, MilestoneRecordDto>;

    @ApiProperty()
    doneCount!: number;

    @ApiProperty({ description: 'The five milestones minus the skipped ones.' })
    applicableCount!: number;

    @ApiProperty()
    skippedCount!: number;

    @ApiProperty()
    hidden!: boolean;

    @ApiProperty({ description: 'Dismissed, or complete for more than seven days.' })
    dismissed!: boolean;

    @ApiProperty({ nullable: true, type: String, format: 'date-time' })
    completedAt!: string | null;

    @ApiProperty({ nullable: true, type: String, format: 'date-time' })
    evaluatedAt!: string | null;

    @ApiProperty({ type: ChecklistContextDto })
    context!: ChecklistContextDto;
}
