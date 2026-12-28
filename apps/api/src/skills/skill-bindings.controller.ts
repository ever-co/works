import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    ParseUUIDPipe,
    Patch,
    Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { deriveSkillCardState } from '@ever-works/contracts';
import { SkillsService, type SkillBinding } from '@ever-works/agent/skills';
import { CurrentUser } from '../auth/decorators/user.decorator';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { ListTargetBindingsQueryDto, UpdateSkillBindingDto } from './dto/skill.dto';
import type { TargetSkillBindingDto, TargetSkillBindingsDto } from './dto/skill-binding.dto';

/**
 * Agents/Skills/Tasks PR #1017 — Phase 9. Standalone controller for
 * the `DELETE /skill-bindings/:id` endpoint per
 * `features/skills/plan.md §4`. Kept off the main `/skills/:id/...`
 * route so callers can drop a binding without needing the parent
 * skillId at hand (UI deletes the binding row given only its id).
 *
 * The list per target and the change of one binding live here for the
 * same reason: a Work's Skills tab starts from the Work.
 */
@ApiTags('skills')
@Controller('api/skill-bindings')
export class SkillBindingsController {
    constructor(private readonly service: SkillsService) {}

    @Get()
    @ApiOperation({
        summary:
            'List my Skills attached to one target (a Work, Agent, Mission, Idea or the account), and the account-wide ones that reach it too.',
    })
    @HttpCode(HttpStatus.OK)
    async listForTarget(
        @CurrentUser() auth: AuthenticatedUser,
        @Query() query: ListTargetBindingsQueryDto,
    ): Promise<TargetSkillBindingsDto> {
        const { attached, inherited } = await this.service.listTargetBindings(
            auth.userId,
            query.targetType,
            query.targetId,
        );
        return {
            data: attached.flatMap(targetBindingDto),
            inherited: inherited.flatMap(targetBindingDto),
        };
    }

    @Patch(':id')
    @ApiOperation({
        summary:
            'Change what one attached Skill is used for: Agent runs, Work generation, and its priority.',
    })
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 60, ttl: 60_000 } })
    async update(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
        @Body() body: UpdateSkillBindingDto,
    ): Promise<SkillBinding> {
        return this.service.updateBinding(auth.userId, id, {
            priority: body.priority ?? undefined,
            injectIntoAgent: body.injectIntoAgent ?? undefined,
            injectIntoGenerator: body.injectIntoGenerator ?? undefined,
        });
    }

    @Delete(':id')
    @ApiOperation({ summary: 'Remove one Skill binding by id.' })
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 60, ttl: 60_000 } })
    async remove(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
    ): Promise<{ deleted: true }> {
        return this.service.removeBinding(auth.userId, id);
    }
}

function targetBindingDto(binding: SkillBinding): TargetSkillBindingDto[] {
    const { skill } = binding;
    if (!skill) return [];
    return [
        {
            id: binding.id,
            skillId: binding.skillId,
            targetType: binding.targetType,
            targetId: binding.targetId ?? null,
            priority: binding.priority,
            injectIntoAgent: binding.injectIntoAgent,
            injectIntoGenerator: binding.injectIntoGenerator,
            skill: {
                id: skill.id,
                slug: skill.slug,
                title: skill.title,
                description: skill.description,
                version: skill.version,
                cardState: deriveSkillCardState(skill),
            },
        },
    ];
}
