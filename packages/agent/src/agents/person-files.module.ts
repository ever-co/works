import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DatabaseModule } from '../database/database.module';
import {
    AgentAttachmentRepository,
    MissionAttachmentRepository,
    WorkProposalAttachmentRepository,
} from '../database/repositories/attachment.repositories';
import { AgentAttachment } from '../entities/agent-attachment.entity';
import { Agent } from '../entities/agent.entity';
import { MissionAttachment } from '../entities/mission-attachment.entity';
import { Mission } from '../entities/mission.entity';
import { WorkProposalAttachment } from '../entities/work-proposal-attachment.entity';
import { WorkProposal } from '../entities/work-proposal.entity';
import { PersonFilesService } from './person-files.service';

/** Imports nothing of the Missions, the Ideas or the Agents, so each of them can import it. */
@Module({
    imports: [
        DatabaseModule,
        TypeOrmModule.forFeature([
            Agent,
            AgentAttachment,
            Mission,
            MissionAttachment,
            WorkProposal,
            WorkProposalAttachment,
        ]),
    ],
    providers: [
        MissionAttachmentRepository,
        WorkProposalAttachmentRepository,
        AgentAttachmentRepository,
        PersonFilesService,
    ],
    exports: [PersonFilesService],
})
export class PersonFilesModule {}
