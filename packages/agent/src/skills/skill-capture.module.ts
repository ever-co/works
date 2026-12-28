import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DatabaseModule } from '../database/database.module';
import { AgentRunLogRepository } from '../database/repositories/agent-run-log.repository';
import { AgentRunRepository } from '../database/repositories/agent-run.repository';
import { AgentRepository } from '../database/repositories/agent.repository';
import { AgentRunLog } from '../entities/agent-run-log.entity';
import { AgentRun } from '../entities/agent-run.entity';
import { Agent } from '../entities/agent.entity';
import { FacadesModule } from '../facades/facades.module';
import { SkillCaptureService } from './skill-capture.service';
import { SkillsModule } from './skills.module';

/**
 * Skills shelf: a Skill drafted from a finished run.
 *
 * A module of its own because it needs `AiFacadeService`: `SkillsModule` is a
 * leaf the facades' own dependents import, and stays one.
 *
 * `SKILL_CAPTURE_DISPATCHER` is not bound here, its adapters carry a job
 * runtime. The API binds it in a `@Global()` module; unbound, the service
 * drafts in its own process.
 */
@Module({
    imports: [
        DatabaseModule,
        TypeOrmModule.forFeature([Agent, AgentRun, AgentRunLog]),
        FacadesModule,
        SkillsModule,
    ],
    providers: [AgentRepository, AgentRunRepository, AgentRunLogRepository, SkillCaptureService],
    exports: [SkillCaptureService],
})
export class SkillCaptureModule {}
