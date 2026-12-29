import { Injectable, Logger } from '@nestjs/common';
import { BudgetGuardService } from '@ever-works/agent/budgets';
import type { WorkBudget } from '@ever-works/agent/entities';
import { NotificationService } from '@ever-works/agent/notifications';

/**
 * A budget tells about each threshold once a month. After its cap was changed, what is no longer
 * reached is told again when it is, and the notifications about it go away.
 */
@Injectable()
export class BudgetAlertRestartService {
    private readonly logger = new Logger(BudgetAlertRestartService.name);

    constructor(
        private readonly budgetGuard: BudgetGuardService,
        private readonly notificationService: NotificationService,
    ) {}

    /** Never throws: the new cap is saved and holds, whatever happens to the notifications. */
    async afterChange(budget: WorkBudget): Promise<void> {
        try {
            const unreached = await this.budgetGuard.forgetUnreachedThresholds(budget);
            await this.notificationService.settleWorkBudgetThresholds(budget.id, unreached);
        } catch (error) {
            this.logger.warn(
                `Budget ${budget.id} may not tell about its new cap this month: ${String(error)}`,
            );
        }
    }

    async afterDelete(budgetId: string): Promise<void> {
        await this.notificationService.settleWorkBudget(budgetId);
    }
}
