import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { AccountBudgetThresholdCrossedEvent } from '@ever-works/agent/budgets';
import { NotificationService } from '@ever-works/agent/notifications';

/** Tells an account's owner, once a month each, that 80% and 100% of the account-wide cap are spent. */
@Injectable()
export class AccountBudgetNoticeHandler {
    private readonly logger = new Logger(AccountBudgetNoticeHandler.name);

    constructor(private readonly notificationService: NotificationService) {}

    @OnEvent(AccountBudgetThresholdCrossedEvent.EVENT_NAME)
    async handle(event: AccountBudgetThresholdCrossedEvent): Promise<void> {
        try {
            await this.notificationService.notifyAccountBudgetThreshold({
                userId: event.userId,
                threshold: event.threshold,
                currentSpendCents: event.currentSpendCents,
                capCents: event.capCents,
                currency: event.currency,
                allowOverage: event.allowOverage,
                periodStart: event.periodStart,
            });
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            this.logger.warn(
                `Could not write the account-wide cap notice of user ${event.userId}: ${reason}`,
            );
        }
    }
}
