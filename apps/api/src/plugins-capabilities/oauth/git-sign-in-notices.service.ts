import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { GitFacadeService } from '@ever-works/agent/facades';
import { NotificationService } from '@ever-works/agent/notifications';
import { PluginEvents } from '@ever-works/agent/plugins';
import type { PluginSettingsChangedPayload } from '@ever-works/plugin';

/** The setting a person saves a Git token in. */
const TOKEN_SETTING = 'accessToken';

/**
 * "Git Authentication Expired" goes away when the person signs in again. A run that worked says
 * nothing about it: it may have signed in with the installation's token or as somebody else.
 */
@Injectable()
export class GitSignInNoticesService {
    private readonly logger = new Logger(GitSignInNoticesService.name);

    constructor(
        private readonly gitFacade: GitFacadeService,
        private readonly notificationService: NotificationService,
    ) {}

    /** Never throws: the new connection is saved, and must not fail over a notification. */
    async settle(userId: string, providerId: string): Promise<void> {
        try {
            if (this.isGitProvider(providerId)) {
                await this.notificationService.settleGitAuthExpired(userId, providerId);
            }
        } catch (error) {
            this.logger.warn(`The Git notice of ${providerId} stays open: ${String(error)}`);
        }
    }

    @OnEvent(PluginEvents.SETTINGS_CHANGED)
    async onSettingsChanged(event: PluginSettingsChangedPayload): Promise<void> {
        const isOfOnePerson = event.scope === 'user' && Boolean(event.userId);
        if (isOfOnePerson && event.changedKeys.includes(TOKEN_SETTING)) {
            await this.settle(event.userId, event.pluginId);
        }
    }

    private isGitProvider(providerId: string): boolean {
        return this.gitFacade.getAvailableProviders().some(({ id }) => id === providerId);
    }
}
