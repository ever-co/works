import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MissionWork } from '../entities/mission-work.entity';
import { TeamResource } from '../entities/team-resource.entity';
import { Team } from '../entities/team.entity';
import { RecordVisibilityModule } from '../record-visibility/record-visibility.module';
import { OrgMemoryGroupsService } from './org-memory-groups.service';

/**
 * Apart from `KnowledgeBaseModule`, which the workers load as well: only the Memory
 * page asks which Missions and Teams a person may narrow it to.
 */
@Module({
    imports: [RecordVisibilityModule, TypeOrmModule.forFeature([MissionWork, Team, TeamResource])],
    providers: [OrgMemoryGroupsService],
    exports: [OrgMemoryGroupsService],
})
export class OrgMemoryGroupsModule {}
