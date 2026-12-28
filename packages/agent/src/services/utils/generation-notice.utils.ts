import type { Logger } from '@nestjs/common';
import type { User } from '@src/entities/user.entity';
import type { Work } from '@src/entities/work.entity';
import type {
    GenerationOperation,
    NotificationService,
} from '@src/notifications/notification.service';
import { isGenerationCancelledError } from '../../utils/generation-cancellation.utils';
import { classifyGenerationError, notifyForClassifiedError } from './error-classification.utils';

export type GenerationNotice = {
    notificationService?: NotificationService;
    logger: Pick<Logger, 'warn'>;
    /** Whoever started the run: the person at the button, or the one the schedule belongs to. */
    user: Pick<User, 'id'>;
    work: Pick<Work, 'id' | 'name' | 'userId'>;
    operation?: GenerationOperation;
};

/**
 * Tells a person that their run stopped on an error. Silent when they cancelled it themselves.
 * Never throws: the run is already recorded as failed, and its own error is the one to pass on.
 */
export async function tellGenerationFailed(
    notice: GenerationNotice,
    error: unknown,
): Promise<void> {
    const { notificationService, logger, user, work, operation } = notice;
    if (!notificationService || isGenerationCancelledError(error)) {
        return;
    }

    try {
        await notifyForClassifiedError(
            notificationService,
            user.id,
            work.id,
            work.name,
            classifyGenerationError(error),
            operation,
        );
    } catch (notifyError) {
        logger.warn(`Failed to tell about the failed run of work ${work.id}: ${notifyError}`);
    }
}

/**
 * A run succeeded, so the next failure of this Work is news again, for whoever ran it and for the
 * owner. Whoever ran it is told too, when they switched that on. Never throws: a run that worked
 * must not end as a failed one.
 */
export async function tellGenerationSucceeded(notice: GenerationNotice): Promise<void> {
    const { notificationService, logger, user, work, operation } = notice;
    if (!notificationService) {
        return;
    }

    const people = new Set([user.id, work.userId].filter(Boolean));
    try {
        for (const userId of people) {
            await notificationService.settleGenerationFailure(userId, work.id);
        }
        await notificationService.notifyWorkGenerationFinished({
            userId: user.id,
            workId: work.id,
            workName: work.name,
            operation,
        });
    } catch (notifyError) {
        logger.warn(`Failed to tell about the finished run of work ${work.id}: ${notifyError}`);
    }
}
