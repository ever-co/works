import { Module } from '@nestjs/common';
import { AgentApprovalsModule as AgentAgentApprovalsModule } from '@ever-works/agent/agent-approvals';
import { AgentsModule as AgentAgentsModule } from '@ever-works/agent/agents';
import { DistributedTaskLockService } from '@ever-works/agent/cache';
import { DatabaseModule } from '@ever-works/agent/database';
import { AuthModule } from '../auth/auth.module';
import { AgentApprovalsController } from './agent-approvals.controller';
import { HeldActionSweepCronService } from './held-action-sweep-cron.service';

/**
 * Agent Action Approval Queue — api-side module. Mounts the
 * controller; defers to the agent-side `AgentApprovalsModule` for the
 * service + entity + repositories. Mirrors the api-side AgentsModule /
 * TasksModule structure.
 */
@Module({
    imports: [AgentAgentApprovalsModule, AgentAgentsModule, AuthModule, DatabaseModule],
    controllers: [AgentApprovalsController],
    providers: [HeldActionSweepCronService, DistributedTaskLockService],
})
export class AgentApprovalsModule {}
