import type { Logger } from '@nestjs/common';
import type { User } from '@src/entities/user.entity';
import type { Work } from '@src/entities/work.entity';
import type {
    GenerationOperation,
    NotificationService,
} from '@src/notifications/notification.service';
import { isGenerationCancelledError } from '../../utils/generation-cancellation.utils';
import {
    classifyGenerationError,
    detectGitProvider,
    notifyForClassifiedError,
    UNNAMED_AI_PROVIDER,
    UNNAMED_GIT_PROVIDER,
    type ErrorClassification,
} from './error-classification.utils';

export type GenerationNotice = {
    notificationService?: NotificationService;
    logger: Pick<Logger, 'warn'>;
    /** Whoever started the run: the person at the button, or the one the schedule belongs to. */
    user: Pick<User, 'id'>;
    work: Pick<Work, 'id' | 'name' | 'userId'> &
        Partial<Pick<Work, 'gitProvider' | 'storageProvider'>>;
    operation?: GenerationOperation;
};

/** The platform signs in to the repositories it keeps itself: nobody can reconnect that. */
const PLATFORM_GIT_STORAGE = 'ever-works-git';

function classifyGitSignIn(
    classification: ErrorClassification,
    work: GenerationNotice['work'],
    readsFromGit: boolean,
): ErrorClassification {
    if (work.storageProvider === PLATFORM_GIT_STORAGE && !readsFromGit) {
        return { ...classification, type: 'unknown', provider: '' };
    }
    if (classification.provider !== UNNAMED_GIT_PROVIDER) {
        return classification;
    }
    return { ...classification, provider: detectGitProvider(work.gitProvider ?? '') };
}

/**
 * An import and a source update sign in to a Git provider first. When a refused sign-in names no
 * provider at all, "AI Provider Error" would send the person to the wrong settings.
 */
function classifyRunError(error: unknown, notice: GenerationNotice): ErrorClassification {
    const { operation, work } = notice;
    const classification = classifyGenerationError(error);
    const readsFromGit = operation === 'import' || operation === 'source-sync';
    if (classification.type === 'git_auth') {
        return classifyGitSignIn(classification, work, readsFromGit);
    }
    const isAiProviderError = classification.type === 'ai_provider';
    const isUnnamed = classification.provider === UNNAMED_AI_PROVIDER;
    if (readsFromGit && isAiProviderError && isUnnamed) {
        return { ...classification, type: 'unknown', provider: '' };
    }
    return classification;
}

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
            classifyRunError(error, notice),
            operation,
        );
    } catch (notifyError) {
        logger.warn(`Failed to tell about the failed run of work ${work.id}: ${notifyError}`);
    }
}

/**
 * A run succeeded, so the next failure of this Work is news again, for whoever ran it and for the
 * owner. Never throws: a run that worked must not end as a failed one.
 */
export async function settleFailureNotices(notice: GenerationNotice): Promise<void> {
    const { notificationService, logger, user, work } = notice;
    if (!notificationService) {
        return;
    }

    const people = new Set([user.id, work.userId].filter(Boolean));
    try {
        for (const userId of people) {
            await notificationService.settleGenerationFailure(userId, work.id);
        }
    } catch (settleError) {
        logger.warn(`Failed to settle the failure notice of work ${work.id}: ${settleError}`);
    }
}

/** {@link settleFailureNotices}, and tells whoever ran it, when they switched that on. */
export async function tellGenerationSucceeded(notice: GenerationNotice): Promise<void> {
    await settleFailureNotices(notice);
    const { notificationService, logger, user, work, operation } = notice;
    try {
        await notificationService?.notifyWorkGenerationFinished({
            userId: user.id,
            workId: work.id,
            workName: work.name,
            operation,
        });
    } catch (notifyError) {
        logger.warn(`Failed to tell about the finished run of work ${work.id}: ${notifyError}`);
    }
}
