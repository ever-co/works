import type { NotificationService } from '@src/notifications/notification.service';
import { tellGenerationFailed, type GenerationNotice } from './generation-notice.utils';

describe('tellGenerationFailed: a refused sign-in', () => {
    const refusedByGit = new Error('HTTP Error: 401 Unauthorized');
    const refusedByNobodyNamed = new Error('authentication failed');

    function build(
        operation: GenerationNotice['operation'],
        storage: Pick<GenerationNotice['work'], 'gitProvider' | 'storageProvider'> = {
            gitProvider: 'gitlab',
            storageProvider: 'user-gitlab',
        },
    ) {
        const service = {
            notifyAiProviderError: jest.fn().mockResolvedValue(undefined),
            notifyGitAuthExpired: jest.fn().mockResolvedValue(undefined),
            notifyGenerationFailed: jest.fn().mockResolvedValue(undefined),
        };
        const notice: GenerationNotice = {
            notificationService: service as unknown as NotificationService,
            logger: { warn: jest.fn() },
            user: { id: 'user-1' },
            work: { id: 'work-1', name: 'Best Tools', userId: 'user-1', ...storage },
            operation,
        };
        return { service, notice };
    }

    it.each(['generation', 'import', 'source-sync'] as const)(
        'of the Git library in a %s asks to reconnect the Git provider of the Work',
        async (operation) => {
            const { service, notice } = build(operation);

            await tellGenerationFailed(notice, refusedByGit);

            expect(service.notifyGitAuthExpired).toHaveBeenCalledWith('user-1', 'GitLab');
            expect(service.notifyAiProviderError).not.toHaveBeenCalled();
        },
    );

    it('goes by the name in the error before the one of the Work', async () => {
        const { service, notice } = build('generation');
        await tellGenerationFailed(notice, new Error('github token expired'));
        expect(service.notifyGitAuthExpired).toHaveBeenCalledWith('user-1', 'GitHub');
    });

    it('names no provider when neither the error nor the Work does', async () => {
        const { service, notice } = build('generation', {});
        await tellGenerationFailed(notice, refusedByGit);
        expect(service.notifyGitAuthExpired).toHaveBeenCalledWith('user-1', 'Git Provider');
    });

    it('does not ask the person to reconnect a repository the platform keeps itself', async () => {
        const platformStorage = { gitProvider: 'github', storageProvider: 'ever-works-git' };
        const { service, notice } = build('generation', platformStorage);

        await tellGenerationFailed(notice, refusedByGit);

        expect(service.notifyGitAuthExpired).not.toHaveBeenCalled();
        expect(service.notifyGenerationFailed).toHaveBeenCalledTimes(1);
    });

    it.each(['import', 'source-sync'] as const)(
        'of a %s is not blamed on an AI provider the error does not name',
        async (operation) => {
            const { service, notice } = build(operation);

            await tellGenerationFailed(notice, refusedByNobodyNamed);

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
        await tellGenerationFailed(generation.notice, refusedByNobodyNamed);
        expect(generation.service.notifyAiProviderError).toHaveBeenCalledTimes(1);
    });
});
