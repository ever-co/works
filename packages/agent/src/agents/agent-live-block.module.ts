import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BudgetsModule } from '../budgets/budgets.module';
import { DatabaseModule } from '../database/database.module';
import { AgentBudgetRepository } from '../database/repositories/agent-budget.repository';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import { AgentBudget } from '../entities/agent-budget.entity';
import { AgentRun } from '../entities/agent-run.entity';
import { AgentLiveBlockService } from './agent-live-block.service';

/** A leaf of its own, because `AgentsModule` does not import `DatabaseModule`. */
@Module({
    imports: [DatabaseModule, BudgetsModule, TypeOrmModule.forFeature([AgentBudget, AgentRun])],
    // `DatabaseModule` does not hand out the two repositories of the Agents.
    providers: [AgentBudgetRepository, AgentRunRepository, AgentLiveBlockService],
    exports: [AgentLiveBlockService],
})
export class AgentLiveBlockModule {}
