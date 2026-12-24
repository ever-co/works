import { DataSource } from 'typeorm';
import { redactRow } from './account-transfer/backup/redaction';
import { TypeOrmBackupRowSource } from './account-transfer/backup/backup-row-source';
import { AgentsService } from './agents/agents.service';
import { ENTITIES } from './database/_entities-inventory';
import {
    AgentAttachmentRepository,
    MissionAttachmentRepository,
    WorkProposalAttachmentRepository,
} from './database/repositories/attachment.repositories';
import { TaskAttachmentRepository } from './database/repositories/task-side.repositories';
import { AgentAttachment } from './entities/agent-attachment.entity';
import { MissionAttachment } from './entities/mission-attachment.entity';
import { TaskAttachment } from './entities/task-attachment.entity';
import { UserUpload } from './entities/user-upload.entity';
import { WorkProposalAttachment } from './entities/work-proposal-attachment.entity';
import { MissionsService } from './missions/missions.service';
import { WorkProposalService } from './user-research/work-proposal.service';

const PERSON = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const UPLOAD = 'a'.repeat(64);

type Listed = { uploadId: string; filename?: string | null };

/** Attaches and lists the way one service does, for the Agent, Mission or Idea with id `OWNER`. */
interface AttachmentOwner {
    kind: string;
    attach: (sentName?: string) => Promise<Listed>;
    list: () => Promise<Listed[]>;
}

/**
 * Anna uploads `draft.txt`, and later attaches the same text as `notes.txt`. The bytes are stored
 * once, as `draft.txt`. On in-memory better-sqlite3 with the real repositories.
 */
describe('the name a file is attached under', () => {
    let dataSource: DataSource;
    let owners: AttachmentOwner[];

    const owner = (kind: string): AttachmentOwner => {
        const found = owners.find((candidate) => candidate.kind === kind);
        if (!found) throw new Error(`no ${kind}`);
        return found;
    };

    beforeEach(async () => {
        dataSource = new DataSource({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: ENTITIES,
            synchronize: true,
        });
        await dataSource.initialize();
        // The rows an attachment points at are not what is under test.
        await dataSource.query('PRAGMA foreign_keys = OFF');

        const uploads = dataSource.getRepository(UserUpload);
        await uploads.save({
            userId: PERSON,
            sha256: UPLOAD,
            storageProvider: 'local-fs',
            storagePath: `${PERSON}/${UPLOAD}.txt`,
            originalFilename: 'draft.txt',
            mimeType: 'text/plain',
            fileSize: 12,
        });

        const agents = new AgentsService(
            { findByIdAndUser: async () => ({ id: OWNER, userId: PERSON }) } as never,
            {} as never,
            {} as never,
            new AgentAttachmentRepository(dataSource.getRepository(AgentAttachment)),
            undefined,
            undefined,
            undefined,
            uploads,
        );
        const missions = new MissionsService(
            { findOne: async () => ({ id: OWNER, userId: PERSON }) } as never,
            {} as never,
            undefined,
            new MissionAttachmentRepository(dataSource.getRepository(MissionAttachment)),
            uploads,
        );
        const ideas = new WorkProposalService(
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            { findByIdForUser: async () => ({ id: OWNER, userId: PERSON }) } as never,
            {} as never,
            {} as never,
            new WorkProposalAttachmentRepository(dataSource.getRepository(WorkProposalAttachment)),
            uploads,
        );
        owners = [
            {
                kind: 'Agent',
                attach: (name) => agents.addAttachment(PERSON, OWNER, UPLOAD, undefined, name),
                list: () => agents.listAttachments(PERSON, OWNER),
            },
            {
                kind: 'Mission',
                attach: (name) => missions.addAttachment(PERSON, OWNER, UPLOAD, undefined, name),
                list: () => missions.listAttachments(PERSON, OWNER),
            },
            {
                kind: 'Idea',
                attach: (name) => ideas.addAttachment(PERSON, OWNER, UPLOAD, name),
                list: () => ideas.listAttachments(PERSON, OWNER),
            },
        ];
    });

    afterEach(async () => {
        if (dataSource?.isInitialized) await dataSource.destroy();
    });

    describe.each(['Agent', 'Mission', 'Idea'])('on the files of an %s', (kind) => {
        it('is the one it was sent with, and the stored upload keeps its own', async () => {
            const attached = await owner(kind).attach('notes.txt');

            expect(attached.filename).toBe('notes.txt');
            expect(await owner(kind).list()).toEqual([
                expect.objectContaining({ uploadId: UPLOAD, filename: 'notes.txt' }),
            ]);
            const upload = await dataSource.getRepository(UserUpload).findOneByOrFail({});
            expect(upload.originalFilename).toBe('draft.txt');
        });

        it('is the one of the upload when a client sends none', async () => {
            await owner(kind).attach();

            expect(await owner(kind).list()).toEqual([
                expect.objectContaining({ uploadId: UPLOAD, filename: 'draft.txt' }),
            ]);
        });

        it('stays when the same file is attached again under another name', async () => {
            const first = await owner(kind).attach('notes.txt');
            const second = await owner(kind).attach('copy of notes.txt');

            expect(second).toEqual(first);
            expect(await owner(kind).list()).toHaveLength(1);
        });
    });

    it('is still the one of the upload on an Agent row from before the column', async () => {
        await dataSource
            .getRepository(AgentAttachment)
            .save({ agentId: OWNER, uploadId: UPLOAD, filename: null });

        expect(await owner('Agent').list()).toEqual([
            expect.objectContaining({ filename: 'draft.txt' }),
        ]);
    });

    it('goes into the backup of the workspace', async () => {
        await owner('Agent').attach('notes.txt');
        await owner('Mission').attach('notes.txt');
        await new TaskAttachmentRepository(dataSource.getRepository(TaskAttachment)).add(
            OWNER,
            PERSON,
            'initial',
            undefined,
            'notes.txt',
        );

        const source = new TypeOrmBackupRowSource(dataSource);
        for (const [entity, column] of [
            ['AgentAttachment', 'agentId'],
            ['MissionAttachment', 'missionId'],
            ['TaskAttachment', 'taskId'],
        ]) {
            const [row] = await source.page({ entity, equals: { [column]: OWNER } }, 0, 10);
            expect(redactRow(entity, row)).toEqual(
                expect.objectContaining({ filename: 'notes.txt' }),
            );
        }
    });
});
