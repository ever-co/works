import { SKILL_CAPTURE_JOB_LOOKS_MAX, runSkillCaptureJob } from '../skill-capture-job';

const PAYLOAD = {
    skillId: '11111111-1111-4111-8111-111111111111',
    runId: '22222222-2222-4222-8222-222222222222',
    userId: '33333333-3333-4333-8333-333333333333',
};

describe('runSkillCaptureJob', () => {
    const wait = jest.fn(async () => undefined);

    beforeEach(() => wait.mockClear());

    it('asks again while the draft is being written', async () => {
        const draftFromRun = jest
            .fn()
            .mockResolvedValueOnce({ status: 'running' })
            .mockResolvedValueOnce({ status: 'drafted' });

        const result = await runSkillCaptureJob(PAYLOAD, { draftFromRun }, { wait });

        expect(result).toEqual({ status: 'drafted' });
        expect(wait).toHaveBeenCalledTimes(1);
    });

    it('stops asking after a while', async () => {
        const draftFromRun = jest.fn(async () => ({ status: 'running' }));

        await runSkillCaptureJob(PAYLOAD, { draftFromRun }, { wait });

        expect(draftFromRun).toHaveBeenCalledTimes(SKILL_CAPTURE_JOB_LOOKS_MAX);
    });

    it('refuses a payload without a real Skill id', async () => {
        const draftFromRun = jest.fn();

        await expect(
            runSkillCaptureJob({ ...PAYLOAD, skillId: '../secrets' }, { draftFromRun }, { wait }),
        ).rejects.toThrow('payload.skillId');
        expect(draftFromRun).not.toHaveBeenCalled();
    });
});
