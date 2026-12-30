import { Injectable, Logger } from '@nestjs/common';
import type { KbReviewState } from '@ever-works/agent/entities';
import { KnowledgeBaseService } from '@ever-works/agent/services';
import { FilesNoteService, type NotedFile } from '../uploads/files-note.service';
import { UploadsService } from '../uploads/uploads.service';

/** Together with creating the Work this stays below the minute after which a browser gives up. */
const FILES_TIME_LIMIT_MS = 25_000;
const FILES_AT_ONCE = 3;

export interface StartFilesTarget {
    workId: string;
    userId: string;
    reviewState?: KbReviewState;
}

export interface StartFilesAnswer {
    added: number;
    /** Names of the files that are not in the Knowledge Base. */
    left: string[];
}

export interface StartFilesOutcome {
    answer: StartFilesAnswer;
    /** The Knowledge Base documents with the text of the files. */
    documentIds: string[];
}

/** Brings the files a visitor attached on the home page into the Knowledge Base of their new Work. */
@Injectable()
export class StartFilesService {
    private readonly logger = new Logger(StartFilesService.name);

    constructor(
        private readonly notes: FilesNoteService,
        private readonly uploads: UploadsService,
        private readonly knowledgeBase: KnowledgeBaseService,
    ) {}

    /** Never throws: a file that cannot be added must not cost the visitor their start. */
    async addTo(target: StartFilesTarget, filesNote: string): Promise<StartFilesOutcome> {
        const outcome: StartFilesOutcome = { answer: { added: 0, left: [] }, documentIds: [] };
        const note = this.notes.verify(filesNote);
        if (!note) {
            this.logger.warn(`The files of a start were refused, work=${target.workId}`);
            return outcome;
        }

        const endsAt = Date.now() + FILES_TIME_LIMIT_MS;
        const waiting = [...note.files];
        const takeFiles = async () => {
            for (let file = waiting.shift(); file; file = waiting.shift()) {
                await this.addOne(target, note.owner, file, endsAt, outcome);
            }
        };
        await Promise.all(Array.from({ length: FILES_AT_ONCE }, takeFiles));
        return outcome;
    }

    private async addOne(
        target: StartFilesTarget,
        owner: string,
        file: NotedFile,
        endsAt: number,
        outcome: StartFilesOutcome,
    ): Promise<void> {
        try {
            const documentId = await within(endsAt, () => this.store(target, owner, file));
            outcome.answer.added += 1;
            if (documentId) outcome.documentIds.push(documentId);
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            this.logger.warn(`A file of a start was left, work=${target.workId}: ${reason}`);
            outcome.answer.left.push(file.name);
        }
    }

    private async store(
        target: StartFilesTarget,
        owner: string,
        file: NotedFile,
    ): Promise<string | null> {
        const buffer = await this.uploads.readCheckedUpload(owner, file.stored, file.type);
        const { upload, document } = await this.knowledgeBase.createUpload({
            ...target,
            file: {
                buffer,
                originalFilename: file.name,
                mimeType: file.type,
                size: buffer.length,
            },
        });
        // A repeated start finds the file already there and gets no document back.
        return document?.id ?? upload.extractedDocumentId ?? null;
    }
}

async function within<T>(endsAt: number, run: () => Promise<T>): Promise<T> {
    const timeLeft = endsAt - Date.now();
    if (timeLeft <= 0) throw new Error('no time left');
    let timer: NodeJS.Timeout | undefined;
    const timeIsUp = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('took too long')), timeLeft);
    });
    try {
        return await Promise.race([run(), timeIsUp]);
    } finally {
        clearTimeout(timer);
    }
}
