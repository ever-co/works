import { Module } from '@nestjs/common';
import {
    AgentPluginExportService,
    AgentPluginsModule as AgentSideAgentPluginsModule,
    SkillPackageService,
} from '@ever-works/agent/agent-plugins';
import { DatabaseModule } from '@ever-works/agent/database';
import {
    SkillFilesService,
    SkillsModule as AgentSideSkillsModule,
    SkillsService,
} from '@ever-works/agent/skills';
import { SkillFileContentReaderService } from '../skills/skill-file-content-reader.service';
import { SkillsModule } from '../skills/skills.module';
import { AgentPluginsController } from './agent-plugins.controller';

/**
 * API-side Agent Plugins module.
 *
 * Imports the agent-side module rather than listing its services in
 * `providers`. Listing them locally would create a SECOND instance with an
 * unresolvable constructor — both sibling templates (`skills`, `mcp-connections`)
 * import their agent-side module for exactly this reason.
 *
 * `DatabaseModule` is imported because the guards and repositories that
 * later write routes will need resolve `UserRepository` through it; a module
 * mounting an admin-guarded controller without it fails to instantiate the
 * guard at REQUEST time, which no unit test and no `generate:openapi` run
 * catches — that command runs in preview mode and never instantiates
 * providers.
 *
 * `SkillPackageService` is assembled here and not in the agent-side module,
 * which stays free of the skills module: the bytes of a skill's companion
 * files are only reachable through the API's storage.
 */
@Module({
    imports: [AgentSideAgentPluginsModule, AgentSideSkillsModule, DatabaseModule, SkillsModule],
    controllers: [AgentPluginsController],
    providers: [
        {
            provide: SkillPackageService,
            inject: [
                SkillsService,
                SkillFilesService,
                AgentPluginExportService,
                SkillFileContentReaderService,
            ],
            useFactory: (
                skills: SkillsService,
                files: SkillFilesService,
                exporter: AgentPluginExportService,
                bytes: SkillFileContentReaderService,
            ) => new SkillPackageService(skills, files, exporter, bytes),
        },
    ],
})
export class AgentPluginsApiModule {}
