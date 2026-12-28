import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
    AgentAttachmentRepository,
    MissionAttachmentRepository,
    WorkProposalAttachmentRepository,
} from '../database/repositories/attachment.repositories';
import { UserUploadRepository } from '../database/repositories/user-upload.repository';
import { Agent } from '../entities/agent.entity';
import { Mission } from '../entities/mission.entity';
import type { UserUpload } from '../entities/user-upload.entity';
import { WorkProposal } from '../entities/work-proposal.entity';
import type { FilePlace } from '../utils/attached-files';
import { uploadedFile, type UploadedFile } from '../utils/uploaded-file';

/** A file a person put on their own Mission, Idea or Agent. */
export interface PersonFile extends UploadedFile {
    /** Id of the attachment, never of the stored file. */
    id: string;
    addedAt: Date;
}

export interface PersonFilePlace {
    place: FilePlace;
    files: PersonFile[];
}

/** The Mission, the Idea and the Agent whose files a run may use. */
export interface PersonFilePlaceIds {
    missionId?: string | null;
    ideaId?: string | null;
    agentId?: string | null;
}

interface FileOwner {
    userId: string;
    organizationId?: string | null;
}

interface FileAttachment {
    id: string;
    uploadId: string;
    filename?: string | null;
    createdAt: Date;
}

/**
 * The files of a Mission, an Idea or an Agent, for the runs of the person it belongs to. Something
 * that belongs to somebody else has no files here, just as its page does not open.
 */
@Injectable()
export class PersonFilesService {
    constructor(
        @InjectRepository(Mission) private readonly missions: Repository<Mission>,
        @InjectRepository(WorkProposal) private readonly ideas: Repository<WorkProposal>,
        @InjectRepository(Agent) private readonly agents: Repository<Agent>,
        private readonly missionAttachments: MissionAttachmentRepository,
        private readonly ideaAttachments: WorkProposalAttachmentRepository,
        private readonly agentAttachments: AgentAttachmentRepository,
        private readonly uploads: UserUploadRepository,
    ) {}

    async ofPlaces(userId: string, ids: PersonFilePlaceIds): Promise<PersonFilePlace[]> {
        const { missionId, ideaId, agentId } = ids;
        const [ofMission, ofIdea, ofAgent] = await Promise.all([
            this.ofMission(userId, missionId),
            this.ofIdea(userId, ideaId),
            this.ofAgent(userId, agentId),
        ]);
        return [
            { place: 'mission', files: ofMission },
            { place: 'idea', files: ofIdea },
            { place: 'agent', files: ofAgent },
        ];
    }

    async ofMission(userId: string, missionId?: string | null): Promise<PersonFile[]> {
        if (!missionId) return [];
        const mission = await this.missions.findOne({ where: { id: missionId, userId } });
        if (!mission) return [];
        const attachments = await this.missionAttachments.findByMissionId(missionId);
        return this.read(mission, attachments);
    }

    async ofIdea(userId: string, ideaId?: string | null): Promise<PersonFile[]> {
        if (!ideaId) return [];
        const idea = await this.ideas.findOne({ where: { id: ideaId, userId } });
        if (!idea) return [];
        const attachments = await this.ideaAttachments.findByWorkProposalId(ideaId);
        return this.read(idea, attachments);
    }

    async ofAgent(userId: string, agentId?: string | null): Promise<PersonFile[]> {
        if (!agentId) return [];
        const agent = await this.agents.findOne({ where: { id: agentId, userId } });
        if (!agent) return [];
        const attachments = await this.agentAttachments.findByAgentId(agentId);
        return this.read(agent, attachments);
    }

    /** Oldest first. A file whose upload is gone is left out. */
    private async read(
        owner: FileOwner,
        attachments: readonly FileAttachment[],
    ): Promise<PersonFile[]> {
        if (attachments.length === 0) return [];
        const uploadIds = attachments.map((attachment) => attachment.uploadId);
        const uploads = await this.uploads.findOwnedBySha256s(uploadIds, owner.userId);
        const uploadById = uploadsWithin(uploads, owner.organizationId ?? null);
        const oldestFirst = [...attachments].sort(
            (a, b) => Number(a.createdAt) - Number(b.createdAt),
        );
        return oldestFirst.flatMap((attachment) => {
            const upload = uploadById.get(attachment.uploadId.toLowerCase());
            if (!upload) return [];
            const file = uploadedFile(upload, attachment.filename);
            return [{ ...file, id: attachment.id, addedAt: attachment.createdAt }];
        });
    }
}

/**
 * The uploads of the organization, by content hash. A Mission or an Agent moves along when an
 * account becomes an organization and its uploads do not, so one without an organization counts
 * too. One of another organization never does.
 */
function uploadsWithin(
    uploads: readonly UserUpload[],
    organizationId: string | null,
): Map<string, UserUpload> {
    const found = new Map<string, UserUpload>();
    for (const upload of uploads) {
        const isHere = (upload.organizationId ?? null) === organizationId;
        const isPersonal = !upload.organizationId;
        if (isHere) found.set(upload.sha256, upload);
        else if (isPersonal && !found.has(upload.sha256)) found.set(upload.sha256, upload);
    }
    return found;
}
