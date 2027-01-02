import type { NotificationService } from '@src/notifications/notification.service';
import { tellGenerationFailed, type GenerationNotice } from './generation-notice.utils';

describe('tellGenerationFailed: a refused sign-in', () => {
    const refused = new Error('HTTP Error: 401 Unauthorized');

    function build(operation: GenerationNotice['operation']) {
        const service = {
            notifyAiProviderError: jest.fn().mockResolvedValue(undefined),
            notifyGenerationFailed: jest.fn().mockResolvedValue(undefined),
        };
        const notice: GenerationNotice = {
            notificationService: service as unknown as NotificationService,
            logger: { warn: jest.fn() },
            user: { id: 'user-1' },
            work: { id: 'work-1', name: 'Best Tools', userId: 'user-1' },
            operation,
        };
        return { service, notice };
    }

    it.each(['import', 'source-sync'] as const)(
        'of a %s is not blamed on an AI provider the error does not name',
        async (operation) => {
            const { service, notice } = build(operation);

            await tellGenerationFailed(notice, refused);

            expect(service.notifyAiProviderError).not.toHaveBeenCalled();
            expect(service.notifyGenerationFailed).toHaveBeenCalledWith(
                expect.objectContaining({ workId: 'work-1', operation }),
            );
        },
    );

    it('stays an AI provider error when the error names one, and for a generation', async () => {
        const named = build('import');
        await tellGenerationFailed(named.notice, new Error('OpenAI: invalid_api_key'));
        expect(named.service.notifyAiProviderError).toHaveBeenCalledTimes(1);

        const generation = build('generation');
        await tellGenerationFailed(generation.notice, refused);
        expect(generation.service.notifyAiProviderError).toHaveBeenCalledTimes(1);
    });
});
