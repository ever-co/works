import { Module } from '@nestjs/common';
import {
    SkillCaptureModule,
    SkillRepairModule,
    SkillsModule as AgentSkillsModule,
} from '@ever-works/agent/skills';
import { FacadesModule } from '@ever-works/agent/facades';
import { DatabaseModule } from '@ever-works/agent/database';
import { DistributedTaskLockService } from '@ever-works/agent/cache';
import { SkillCatalogUpdatesService } from './skill-catalog-updates.service';
import { SkillsController } from './skills.controller';
import { SkillCaptureController } from './skill-capture.controller';
import { SkillRepairController } from './skill-repair.controller';
import { SkillBindingsController } from './skill-bindings.controller';
import { SkillFileContentReaderService } from './skill-file-content-reader.service';
import { SkillReadinessSweepCronService } from './skill-readiness-sweep-cron.service';
import { UploadsModule } from '../uploads/uploads.module';

/**
 * Agents/Skills/Tasks PR #1017 — Phase 8.7 + Phase 9. API-side
 * Skills module. Imports the agent-side data module (now with
 * SkillsService + SkillFilesService for write paths) + the facade
 * module and mounts:
 *
 *   - SkillsController         — /api/skills/* (read + write + files)
 *   - SkillBindingsController  — /api/skill-bindings/:id (delete)
 *   - SkillCaptureController   — /api/skills/from-run, /api/skills/:id/accept
 *   - SkillRepairController    — /api/skills/:id/repair
 *
 * Skill files feature: UploadsModule supplies UploadsService (the
 * storage spine the file bytes live behind) and DatabaseModule the
 * `user_uploads` ownership index; SkillFileContentReaderService is
 * the uploads-spine adapter behind the content endpoint AND the
 * agent-side `getSkillFile` tool (the @Global api AgentsModule binds
 * it to the SKILL_FILE_CONTENT_READER token — exported here so that
 * `useExisting` can resolve it).
 *
 * Skills shelf: `SkillReadinessSweepCronService` runs the hourly readiness
 * sweep in-process when Trigger.dev is not the job runtime (gated and
 * distributed-locked, the `WorkScheduleDispatcherCronService` shape), so
 * cached verdicts converge on every install.
 */
@Module({
    imports: [
        AgentSkillsModule,
        SkillCaptureModule,
        SkillRepairModule,
        FacadesModule,
        DatabaseModule,
        UploadsModule,
    ],
    controllers: [
        SkillCaptureController,
        SkillRepairController,
        SkillsController,
        SkillBindingsController,
    ],
    providers: [
        SkillFileContentReaderService,
        SkillCatalogUpdatesService,
        SkillReadinessSweepCronService,
        DistributedTaskLockService,
    ],
    exports: [SkillFileContentReaderService],
})
export class SkillsModule {}
