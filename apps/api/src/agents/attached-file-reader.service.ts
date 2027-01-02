import { Injectable, NotFoundException } from '@nestjs/common';
import {
    ATTACHED_FILE_MAX_BYTES,
    isOutsideOwnWork,
    PersonFilesService,
    readFileText,
    type AttachedFileReader,
    type AttachedFileRun,
    type OpenableFile,
    type PersonFilePlaceIds,
    type PlaceFiles,
} from '@ever-works/agent/agents';
import { ConversationMessageService } from '@ever-works/agent/conversations';
import type { Task } from '@ever-works/agent/entities';
import {
    KnowledgeBaseBufferExtractorService,
    KnowledgeBaseService,
} from '@ever-works/agent/services';
import {
    TaskChatService,
    TasksService,
    type TaskInputUpload,
} from '@ever-works/agent/tasks-domain';
import type { UploadedFile, FilePlace } from '@ever-works/agent/utils';
import { readObjectWithin } from '../uploads/read-object-within';
import { UploadsService } from '../uploads/uploads.service';

/** How far up the Tasks above are looked at. It also ends a chain that points to itself. */
const MAX_TASKS_ABOVE = 3;

/** What the Mission and the Idea are called when they are those of the Agent, not of its Task. */
const PLACE_OF_AGENT: Partial<Record<FilePlace, FilePlace>> = {
    mission: 'agentMission',
    idea: 'agentIdea',
};

/** The files the `getAttachedFile` tool of a run may open. */
@Injectable()
export class AttachedFileReaderService implements AttachedFileReader {
    constructor(
        private readonly tasks: TasksService,
        private readonly knowledgeBase: KnowledgeBaseService,
        private readonly extractor: KnowledgeBaseBufferExtractorService,
        private readonly conversations: ConversationMessageService,
        private readonly uploads: UploadsService,
        private readonly personFiles: PersonFilesService,
        private readonly taskChat: TaskChatService,
    ) {}

    async filesOf(run: AttachedFileRun): Promise<OpenableFile[]> {
        const [ofTask, ofTaskChat, ofConversation, standing] = await Promise.all([
            this.filesOfTask(run),
            this.filesOfTaskChat(run),
            this.filesOfConversation(run),
            this.standingFilesOf(run),
        ]);
        const ofPlaces = standing.flatMap(({ files }) => files);
        return [...ofTask, ...ofTaskChat, ...ofConversation, ...ofPlaces];
    }

    async standingFilesOf(run: AttachedFileRun): Promise<PlaceFiles[]> {
        // Such a run reads the code of others, which must not get at more than the Task's own files.
        if (run.isAppWorkRun) return [];
        const task = run.taskId ? await this.tasks.getOne(run.userId, run.taskId) : null;
        const [ofTasksAbove, ofPerson] = await Promise.all([
            this.filesOfTasksAbove(task, run.userId),
            this.filesOfPersonPlaces(run, task),
        ]);
        if (ofTasksAbove.length === 0) return ofPerson;
        return [{ place: 'taskAbove', files: ofTasksAbove }, ...ofPerson];
    }

    /** The Mission and the Idea a run works for are those of its Task, else those of the Agent. */
    private async filesOfPersonPlaces(
        run: AttachedFileRun,
        task: Task | null,
    ): Promise<PlaceFiles[]> {
        const isOutside = isOutsideOwnWork(run);
        const isTaskPlaced = Boolean(task?.missionId || task?.ideaId || task?.workId);
        const usesPlacesOfAgent = !isTaskPlaced && !isOutside;

        const ids: PersonFilePlaceIds = { missionId: task?.missionId, ideaId: task?.ideaId };
        if (usesPlacesOfAgent) {
            ids.missionId = run.agentMissionId;
            ids.ideaId = run.agentIdeaId;
        }
        if (!isOutside) ids.agentId = run.agentId;

        const places = await this.personFiles.ofPlaces(run.userId, ids);
        return places.map(({ place, files }) => {
            const placeOfAgent = usesPlacesOfAgent ? PLACE_OF_AGENT[place] : undefined;
            return {
                place: placeOfAgent ?? place,
                files: files.map(({ id, addedAt, ...file }) =>
                    this.fileOfPerson(id, addedAt, file),
                ),
            };
        });
    }

    /** The nearest Task first. A file that hangs on several of the Tasks comes once. */
    private async filesOfTasksAbove(task: Task | null, userId: string): Promise<OpenableFile[]> {
        if (!task) return [];
        const above = await this.tasksAbove(task, userId);
        if (above.length === 0) return [];
        const [own, ...others] = await Promise.all(
            [task, ...above].map(({ id }) => this.tasks.listInputUploads(userId, id)),
        );
        const uploads = new Map<string, TaskInputUpload>();
        for (const upload of others.flat()) {
            if (!uploads.has(upload.uploadId)) uploads.set(upload.uploadId, upload);
        }
        for (const { uploadId } of own) uploads.delete(uploadId);
        return [...uploads.values()].map((upload) => this.fileOfWork(upload, userId));
    }

    private async tasksAbove(task: Task, userId: string): Promise<Task[]> {
        const above: Task[] = [];
        let current = task;
        while (current.parentTaskId && above.length < MAX_TASKS_ABOVE) {
            const parent = await this.openTask(userId, current.parentTaskId);
            if (!parent || !isSameOrganization(parent, task)) break;
            above.push(parent);
            current = parent;
        }
        return above;
    }

    /** Null for a Task that is gone or belongs to somebody else. */
    private async openTask(userId: string, taskId: string): Promise<Task | null> {
        try {
            return await this.tasks.getOne(userId, taskId);
        } catch (error) {
            if (error instanceof NotFoundException) return null;
            throw error;
        }
    }

    private async filesOfTask({ taskId, userId }: AttachedFileRun): Promise<OpenableFile[]> {
        if (!taskId) return [];
        const uploads = await this.tasks.listInputUploads(userId, taskId);
        return uploads.map((upload) => this.fileOfWork(upload, userId));
    }

    private async filesOfTaskChat({ taskId, userId }: AttachedFileRun): Promise<OpenableFile[]> {
        if (!taskId) return [];
        const uploads = await this.taskChat.listChatUploads(userId, taskId);
        return uploads.map((upload) => this.fileOfWork(upload, userId));
    }

    private async filesOfConversation(run: AttachedFileRun): Promise<OpenableFile[]> {
        if (!run.conversationMessageId) return [];
        const uploads = await this.conversations.listConversationUploads(
            run.userId,
            run.conversationMessageId,
        );
        return uploads.map(({ id, sentAt, ...file }) => this.fileOfPerson(id, sentAt, file));
    }

    private fileOfWork(upload: TaskInputUpload, userId: string): OpenableFile {
        const { attachmentId, uploadId, workId, ...file } = upload;
        const readBytes = async () => {
            // Checks that the person may view the Work.
            const stored = await this.knowledgeBase.getUploadBytes(workId, uploadId, userId);
            return stored.buffer;
        };
        return this.openable(attachmentId, file, readBytes);
    }

    private fileOfPerson(id: string, addedAt: Date | null, upload: UploadedFile): OpenableFile {
        const { storagePath, ...file } = upload;
        const readBytes = async () => {
            const storage = await this.uploads.getBackend();
            return readObjectWithin(storage, storagePath, ATTACHED_FILE_MAX_BYTES);
        };
        return this.openable(id, { ...file, addedAt }, readBytes);
    }

    private openable(
        id: string,
        file: Omit<OpenableFile, 'id' | 'readText'>,
        readBytes: () => Promise<Buffer>,
    ): OpenableFile {
        return { ...file, id, readText: () => readFileText(this.extractor, file, readBytes) };
    }
}

function isSameOrganization(one: Task, other: Task): boolean {
    return (one.organizationId ?? null) === (other.organizationId ?? null);
}
