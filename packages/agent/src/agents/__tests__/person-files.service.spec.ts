import { PersonFilesService } from '../person-files.service';

const STUDY = 'a'.repeat(64);
const LOGO = 'b'.repeat(64);
const GONE = 'c'.repeat(64);

function upload(sha256: string, organizationId: string | null, storagePath: string) {
    return {
        sha256,
        organizationId,
        storagePath,
        originalFilename: `${storagePath}.pdf`,
        mimeType: 'application/pdf',
        fileSize: '2048',
    };
}

describe('PersonFilesService', () => {
    const findMission = jest.fn();
    const findIdea = jest.fn();
    const findAgent = jest.fn();
    const missionAttachments = jest.fn();
    const ideaAttachments = jest.fn();
    const agentAttachments = jest.fn();
    const findUploads = jest.fn();
    const files = new PersonFilesService(
        { findOne: findMission } as never,
        { findOne: findIdea } as never,
        { findOne: findAgent } as never,
        { findByMissionId: missionAttachments } as never,
        { findByWorkProposalId: ideaAttachments } as never,
        { findByAgentId: agentAttachments } as never,
        { findOwnedBySha256s: findUploads } as never,
    );
    const mission = { id: 'mission-1', userId: 'lena', organizationId: 'org-1' };

    beforeEach(() => {
        findMission.mockReset().mockResolvedValue(mission);
        findIdea.mockReset().mockResolvedValue(null);
        findAgent.mockReset().mockResolvedValue(null);
        missionAttachments.mockReset().mockResolvedValue([]);
        findUploads.mockReset().mockResolvedValue([]);
    });

    it('gives the files of a Mission, oldest first and under the name they were added', async () => {
        const morning = new Date('2026-12-28T09:00:00Z');
        const noon = new Date('2026-12-28T12:00:00Z');
        missionAttachments.mockResolvedValue([
            { id: 'row-3', uploadId: GONE, createdAt: noon },
            { id: 'row-2', uploadId: LOGO.toUpperCase(), createdAt: noon },
            { id: 'row-1', uploadId: STUDY, filename: 'market study.pdf', createdAt: morning },
        ]);
        findUploads.mockResolvedValue([
            upload(LOGO, 'org-1', 'logo'),
            upload(STUDY, 'org-1', 'study'),
        ]);

        const found = await files.ofMission('lena', 'mission-1');

        expect(findMission).toHaveBeenCalledWith({ where: { id: 'mission-1', userId: 'lena' } });
        expect(findUploads).toHaveBeenCalledWith(expect.arrayContaining([STUDY]), 'lena');
        expect(found.map(({ id, filename }) => [id, filename])).toEqual([
            ['row-1', 'market study.pdf'],
            ['row-2', 'logo.pdf'],
        ]);
        expect(found[0]).toEqual({
            id: 'row-1',
            addedAt: morning,
            filename: 'market study.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 2048,
            storagePath: 'study',
        });
    });

    it('gives nothing of a Mission, an Idea or an Agent of somebody else', async () => {
        findMission.mockResolvedValue(null);

        const ids = { missionId: 'mission-1', ideaId: 'idea-1', agentId: 'agent-1' };
        const places = await files.ofPlaces('omar', ids);

        expect(places).toEqual([
            { place: 'mission', files: [] },
            { place: 'idea', files: [] },
            { place: 'agent', files: [] },
        ]);
        expect(findIdea).toHaveBeenCalledWith({ where: { id: 'idea-1', userId: 'omar' } });
        expect(findAgent).toHaveBeenCalledWith({ where: { id: 'agent-1', userId: 'omar' } });
        expect(missionAttachments).not.toHaveBeenCalled();
        expect(findUploads).not.toHaveBeenCalled();
    });

    it('takes an upload from before the organization, never one of another organization', async () => {
        missionAttachments.mockResolvedValue([
            { id: 'row-1', uploadId: STUDY, createdAt: new Date() },
            { id: 'row-2', uploadId: LOGO, createdAt: new Date() },
        ]);
        findUploads.mockResolvedValue([
            upload(STUDY, 'org-2', 'elsewhere'),
            upload(STUDY, null, 'before'),
            upload(LOGO, 'org-2', 'elsewhere'),
        ]);

        const found = await files.ofMission('lena', 'mission-1');

        expect(found.map((file) => file.storagePath)).toEqual(['before']);
    });

    it('asks nothing for a run without a Mission, an Idea and an Agent', async () => {
        await files.ofPlaces('lena', {});

        expect(findMission).not.toHaveBeenCalled();
        expect(findIdea).not.toHaveBeenCalled();
        expect(findAgent).not.toHaveBeenCalled();
    });
});
