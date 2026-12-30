import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DistributedTaskLockService } from '../cache/distributed-task-lock.service';
import { DatabaseModule } from '../database/database.module';
import { AgentRepository } from '../database/repositories/agent.repository';
import { Agent } from '../entities/agent.entity';
import { TasksDomainModule } from '../tasks-domain/tasks.module';
import { SkillRepairService } from './skill-repair.service';
import { SkillsModule } from './skills.module';

/**
 * Skills shelf: repairing a Skill, by hand or by an Agent.
 *
 * A module of its own because it needs the Tasks: they import the Agents, which
 * import `SkillsModule`.
 */
@Module({
    imports: [DatabaseModule, TypeOrmModule.forFeature([Agent]), SkillsModule, TasksDomainModule],
    providers: [AgentRepository, DistributedTaskLockService, SkillRepairService],
    exports: [SkillRepairService],
})
export class SkillRepairModule {}
