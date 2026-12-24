import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AddAgentAttachmentDto } from '../agents/dto/agent.dto';
import { AddMissionAttachmentDto } from '../missions/dto/mission.dto';
import { AddAttachmentDto } from '../tasks/tasks.dto';
import { AddWorkProposalAttachmentDto } from '../work-proposals/dto/work-proposal.dto';

const SHA256 = 'a'.repeat(64);
const UUID = '11111111-1111-4111-8111-111111111111';

const REQUESTS = [
    { kind: 'an Agent', Request: AddAgentAttachmentDto, uploadId: SHA256 },
    { kind: 'a Mission', Request: AddMissionAttachmentDto, uploadId: SHA256 },
    { kind: 'an Idea', Request: AddWorkProposalAttachmentDto, uploadId: SHA256 },
    { kind: 'a Task', Request: AddAttachmentDto, uploadId: UUID },
];

describe.each(REQUESTS)('the name of a file attached to $kind', ({ Request, uploadId }) => {
    const request = (body: Record<string, unknown>) =>
        plainToInstance(Request as new () => { filename?: string | null }, { uploadId, ...body });
    const errorCount = (body: Record<string, unknown>) =>
        validateSync(request(body), { whitelist: true, forbidNonWhitelisted: true }).length;

    it('is optional, as clients without it send none', () => {
        expect(errorCount({})).toBe(0);
        expect(errorCount({ filename: null })).toBe(0);
    });

    it('is taken in any alphabet', () => {
        expect(errorCount({ filename: 'план сада.png' })).toBe(0);
    });

    it('is cleaned as the name of an upload is', () => {
        expect(request({ filename: 'photo\u202egnp.exe' }).filename).toBe('photo_gnp.exe');
    });

    it.each([42, 'x'.repeat(513)])('is refused as %s', (filename) => {
        expect(errorCount({ filename })).toBe(1);
    });
});
