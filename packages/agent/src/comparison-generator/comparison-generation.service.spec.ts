import { ComparisonGenerationService } from './comparison-generation.service';

describe('ComparisonGenerationService while a comparison of the Work is running', () => {
    const lockOfAnotherProcess = {
        delete: jest.fn().mockResolvedValue({ affected: 0 }),
        insert: jest.fn().mockRejectedValue(new Error('duplicate key')),
        findOne: jest.fn().mockResolvedValue({ key: 'comparison-generation-lock:work-1' }),
    };
    const gitFacade = { cloneOrPull: jest.fn() };
    const service = new ComparisonGenerationService(
        {} as any,
        {} as any,
        {} as any,
        gitFacade as any,
        {} as any,
        { findById: jest.fn().mockResolvedValue({ id: 'work-1', userId: 'user-1' }) } as any,
        {} as any,
        {} as any,
        { ensureCanEdit: jest.fn().mockResolvedValue({}) } as any,
        undefined,
        lockOfAnotherProcess as any,
    );
    const alreadyRunning = expect.objectContaining({
        status: 'skipped',
        reason: 'already_running',
    });

    it('names the reason for the next pair, so a client can tell it from "nothing left"', async () => {
        await expect(service.generateNextComparison('work-1', 'user-1')).resolves.toEqual(
            alreadyRunning,
        );
        expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
    });

    it('names the reason for a pair chosen by hand', async () => {
        await expect(
            service.generateManualComparison('work-1', 'user-1', 'watering-can', 'garden-hose'),
        ).resolves.toEqual(alreadyRunning);
        expect(gitFacade.cloneOrPull).not.toHaveBeenCalled();
    });
});
