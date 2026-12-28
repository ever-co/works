import {
    Controller,
    HttpCode,
    HttpStatus,
    NotFoundException,
    Optional,
    Param,
    ParseUUIDPipe,
    Post,
    Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AgentPromptPreviewService, AgentsService } from '@ever-works/agent/agents';
import type { AgentPromptPreview } from '@ever-works/contracts';
import { CurrentUser } from '../auth/decorators/user.decorator';
import {
    refuseMachinePrincipalAction,
    type MachinePrincipalRequest,
} from '../auth/machine-principal';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { ScopeContextService } from '../scope';

/** What "Run now" would send for one Agent (agents/spec.md 5.10). Nothing is sent or stored. */
@ApiTags('agents')
@Controller('api/agents')
export class AgentPromptPreviewController {
    constructor(
        private readonly agents: AgentsService,
        private readonly previews: AgentPromptPreviewService,
        @Optional() private readonly scopeContext?: ScopeContextService,
    ) {}

    @Post(':id/dry-run')
    @ApiOperation({
        summary:
            'Show what run-now would send for this Agent: the text, its size, the Skills, the model and the estimated input cost. Calls no model and stores no run.',
    })
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 30, ttl: 60_000 } })
    async dryRun(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
        @Req() req?: MachinePrincipalRequest,
    ): Promise<AgentPromptPreview> {
        // The same people as run-now: a fleet run may not start an Agent, nor read what it is sent.
        refuseMachinePrincipalAction(
            auth,
            req,
            'preview the prompt of an Agent',
            'a person reads what an Agent is sent in the app.',
            ['fleet-run'],
        );
        await this.agents.getOne(auth.userId, id, this.scopeContext?.getScope());
        const preview = await this.previews.preview(id, auth.userId);
        if (!preview) throw new NotFoundException(`Agent ${id} not found.`);
        return preview;
    }
}
