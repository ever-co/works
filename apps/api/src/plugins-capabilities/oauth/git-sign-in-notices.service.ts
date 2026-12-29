import { Injectable, Logger } from '@nestjs/common';
import { GitFacadeService } from '@ever-works/agent/facades';
import { NotificationService } from '@ever-works/agent/notifications';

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

    private isGitProvider(providerId: string): boolean {
        return this.gitFacade.getAvailableProviders().some(({ id }) => id === providerId);
    }
}
