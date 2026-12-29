import type { GitFacadeService } from '@ever-works/agent/facades';
import type { NotificationService } from '@ever-works/agent/notifications';
import type { PluginSettingsChangedPayload } from '@ever-works/plugin';
import { GitSignInNoticesService } from './git-sign-in-notices.service';
import { GitTokenSavedListener } from './git-token-saved.listener';

describe('GitSignInNoticesService', () => {
    const gitFacade = { getAvailableProviders: () => [{ id: 'github' }] };

    function build(settleGitAuthExpired = jest.fn().mockResolvedValue(undefined)) {
        const service = new GitSignInNoticesService(
            gitFacade as unknown as GitFacadeService,
            { settleGitAuthExpired } as unknown as NotificationService,
        );
        return { service, listener: new GitTokenSavedListener(service), settleGitAuthExpired };
    }

    const saved = (
        change: Partial<PluginSettingsChangedPayload>,
    ): PluginSettingsChangedPayload => ({
        pluginId: 'github',
        changedKeys: ['accessToken'],
        scope: 'user',
        userId: 'mira',
        timestamp: '2026-12-05T10:00:00.000Z',
        ...change,
    });

    it('settles the notice when a person saves a token for a Git provider', async () => {
        const { listener, settleGitAuthExpired } = build();
        await listener.onSettingsChanged(saved({}));
        expect(settleGitAuthExpired).toHaveBeenCalledWith('mira', 'github');
    });

    it.each([
        ['another setting', saved({ changedKeys: ['defaultBranch'] })],
        ['a token for one Work', saved({ scope: 'work', userId: undefined, workId: 'work-1' })],
        ['a plugin that is no Git provider', saved({ pluginId: 'github-storage' })],
    ])('leaves the notice for %s', async (_case, event) => {
        const { listener, settleGitAuthExpired } = build();
        await listener.onSettingsChanged(event);
        expect(settleGitAuthExpired).not.toHaveBeenCalled();
    });

    it('never fails a connection that is already saved', async () => {
        const { service } = build(jest.fn().mockRejectedValue(new Error('no database')));
        await expect(service.settle('mira', 'github')).resolves.toBeUndefined();
    });
});
