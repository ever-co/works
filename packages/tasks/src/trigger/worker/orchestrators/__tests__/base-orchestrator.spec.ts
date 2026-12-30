import { Logger } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GenerateStatusType, type User, type Work } from '@ever-works/agent/entities';
import type { NotificationService } from '@ever-works/agent/notifications';
import type { WorkOperationsService } from '@ever-works/agent/work-operations';
import { BaseOrchestrator } from '../base-orchestrator';

const { tellGenerationFailed } = vi.hoisted(() => ({ tellGenerationFailed: vi.fn() }));

vi.mock('@ever-works/agent/services', () => ({
    tellGenerationFailed,
    tellGenerationSucceeded: vi.fn(),
}));

class ImportOrchestrator extends BaseOrchestrator {
    protected readonly logger = new Logger('ImportOrchestrator');
    protected readonly operationLabel = 'Import';
    protected readonly operation = 'import';
}

describe('BaseOrchestrator: a run that died without saying so', () => {
    const user = { id: 'user-1' } as User;
    const notifications = {} as NotificationService;
    const workOperations = {
        recordGenerationFinishTime: vi.fn().mockResolvedValue(undefined),
        updateGenerateStatus: vi.fn().mockResolvedValue(undefined),
        updateGenerationHistory: vi.fn().mockResolvedValue(undefined),
        emitGenerationCompleted: vi.fn().mockResolvedValue(undefined),
    } as unknown as WorkOperationsService;

    const closeAfter = (status: GenerateStatusType) => {
        const work = { id: 'work-1', name: 'Best Tools', generateStatus: { status } } as Work;
        return new ImportOrchestrator(workOperations, notifications).handleFailure({
            work,
            user,
            historyId: 'history-1',
            errorMessage: 'out of memory',
        });
    };

    beforeEach(() => {
        tellGenerationFailed.mockReset();
    });

    it('is told to the person who started it', async () => {
        await closeAfter(GenerateStatusType.GENERATING);

        expect(tellGenerationFailed).toHaveBeenCalledTimes(1);
        const [notice, error] = tellGenerationFailed.mock.calls[0];
        expect(notice).toMatchObject({ notificationService: notifications, operation: 'import' });
        expect(notice.user).toBe(user);
        expect(error.message).toBe('out of memory');
    });

    it('is not told a second time after the run recorded its own error', async () => {
        await closeAfter(GenerateStatusType.ERROR);

        expect(tellGenerationFailed).not.toHaveBeenCalled();
    });
});
