import { Injectable, Logger, BadRequestException, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
    readNotificationText,
    type NotificationText,
    type NotificationTextValue,
} from '@ever-works/contracts';
import { ACCOUNT_BUDGET_SETTINGS_PATH } from '@src/budgets/budget-exceeded.exception';
import { NotificationRepository } from '@src/database/repositories/notification.repository';
import { Notification } from '@src/entities/notification.entity';
import {
    CreateNotificationDto,
    NotificationQueryOptions,
    NotificationType,
    NotificationCategory,
} from '@src/entities/notification.types';
import { sanitizeName, sanitizeDescription } from '@src/utils/sanitize.util';
import { redactSecrets } from '@src/utils/secret-scan';
import {
    detectGitProvider,
    UNNAMED_GIT_PROVIDER,
} from '@src/services/utils/error-classification.utils';
import { AI_SETTINGS_PATH, BILLING_SETTINGS_PATH, GIT_SETTINGS_PATH } from './notification-paths';
import {
    NOTIFICATION_TEXTS,
    phrase,
    writeNotification,
    type NotificationPhrase,
    type NotificationSentences,
    type WrittenNotification,
} from './notification-texts';
import { UserNotificationSubscriptionService } from './user-notification-subscription.service';

/**
 * Notifications v2 (EW-664 / EW-678) — payload emitted on
 * `notifications-v2.fanout-requested` after every in-app producer
 * call. The api layer's `NotificationFanoutListener` consumes this and
 * delegates to `NotificationChannelFacadeService` for the multi-channel
 * fanout. Keeping the listener in the api layer avoids pulling the
 * channel-facade + subscription-resolver deps into the agent package.
 */
export interface NotificationFanoutEvent {
    readonly userId: string;
    readonly eventKey: string;
    readonly title: string;
    readonly message: string;
    readonly actionUrl?: string;
    readonly actionLabel?: string;
    /** Which sentences these words are, for whoever writes them in another language. */
    readonly text?: NotificationText;
    readonly urgent: boolean;
    /**
     * Attention controls (AW-13) — true when the in-app row for this call
     * already existed (a live notification with the same deduplication key),
     * so no new in-app notification was written. Routing uses it to avoid
     * emailing the owner again about the same still-open notification.
     */
    readonly deduplicated?: boolean;
}

export const NOTIFICATION_FANOUT_EVENT = 'notifications-v2.fanout-requested';

/** What the two notices about a failing recurring Task say. */
export interface TaskScheduleFailureNotice {
    readonly userId: string;
    /** The recurring Task itself. */
    readonly templateId: string;
    readonly scheduleName: string;
    /** The Task of the latest failed fire. */
    readonly failedTaskId: string;
    readonly failures: number;
    readonly pausesAfter: number;
    readonly error: string | null;
}

/** What a Work was doing when it stopped, for the words of the notification. */
export type GenerationOperation = 'generation' | 'import' | 'source-sync';

const GENERATION_FAILURE_SENTENCES: Record<
    GenerationOperation,
    Pick<NotificationSentences, 'title' | 'message'>
> = {
    generation: { title: 'generationFailed', message: 'generationFailed' },
    import: { title: 'importFailed', message: 'importFailed' },
    'source-sync': { title: 'updateFailed', message: 'updateFailed' },
};

const GENERATION_FINISHED_SENTENCES: Record<
    GenerationOperation,
    Pick<NotificationSentences, 'title' | 'message'>
> = {
    generation: { title: 'generationFinished', message: 'generationFinished' },
    import: { title: 'importFinished', message: 'importFinished' },
    'source-sync': { title: 'updateFinished', message: 'updateFinished' },
};

/** The causes a person can act on. Any other one is told without its raw text. */
const MISSION_BLOCKED_CAUSES: Readonly<Record<string, NotificationPhrase>> = {
    ai_credits: 'noAiCredits',
    ai_busy: 'aiProviderBusy',
    ai_provider: 'aiProviderFailed',
    git_auth: 'gitSignInExpired',
};

const SESSION_SENTENCES = {
    'needs-you': { title: 'sessionNeedsYou', withText: 'sessionNeedsYouText' },
    finished: { title: 'sessionFinished', withText: 'sessionFinishedText' },
    failed: { title: 'sessionFailed', withText: 'sessionFailedText' },
} as const;

const BUDGET_TITLES = {
    '75': 'budgetNear',
    '90': 'budgetNear',
    '100': 'budgetReached',
    overage: 'budgetOverage',
} as const;

const BUDGET_PERCENT = { '75': 75, '90': 90, '100': 100, overage: 100 } as const;

/** A sender writes this field: anything but a bare address is not repeated. */
const EMAIL_ADDRESS = /^[^\s@<>()[\]\\,;:"/]{1,64}@[^\s@<>()[\]\\,;:"/]{1,255}$/;

/** One key per run, so a run that moves its Task twice is told once. */
function agentTaskCompletedKey(runId: string): string {
    return `agent_task_completed_${runId}`;
}

/** The key of the notification that names the cause (an account problem). */
function generationCauseKey(workId: string): string {
    return `generation_error_${workId}`;
}

/** Without a cause it has a key of its own, so an open one never hides the cause when it is known. */
function generationFailureKey(workId: string): string {
    return `generation_failed_${workId}`;
}

const CREDITS_BALANCE_KEY = 'credits_balance_exhausted';

/** The end of the unpaid period follows. */
const PAYG_PAST_DUE_KEYS = 'payg_past_due_';

function schedulePausedKey(workId: string): string {
    return `schedule_paused_${workId}`;
}

type WorkBudgetThreshold = '75' | '90' | '100' | 'overage';

function workBudgetKeys(budgetId: string): string {
    return `budget_${budgetId}_`;
}

/** The month and the amount of the cap follow. */
function workBudgetThresholdKeys(budgetId: string, threshold: WorkBudgetThreshold): string {
    return `${workBudgetKeys(budgetId)}${threshold}_`;
}

/** `provider`: its name for people, as {@link detectGitProvider} answers it. */
function gitAuthExpiredKey(provider: string): string {
    return `git_auth_expired_${provider.toLowerCase()}`;
}

/**
 * A provider that fails on every call would send the next notification, and its
 * e-mail, right after the last one was put away.
 */
const PROVIDER_ERROR_REST_MS = 24 * 60 * 60 * 1000;

interface InAppOptions {
    /** The condition can come back: a new notification takes the key of a dismissed one. */
    renewWhenDismissed?: boolean;
    /** With `renewWhenDismissed`: the least time between the dismissed notification and the next. */
    restMs?: number;
}

function mayRenew(dismissed: Notification, options: InAppOptions): boolean {
    if (!options.renewWhenDismissed) {
        return false;
    }
    const age = Date.now() - new Date(dismissed.createdAt).getTime();
    return !options.restMs || age >= options.restMs;
}

/** An error that names no provider calls it by a phrase of our own, which has translations. */
function providerValue(provider: string, unnamed: NotificationPhrase): NotificationTextValue {
    if (provider === NOTIFICATION_TEXTS.phrases[unnamed]) {
        return phrase(unnamed);
    }
    return provider;
}

function goalCheckFailingKey(goalId: string): string {
    return `goal_check_failing_${goalId}`;
}

@Injectable()
export class NotificationService {
    private readonly logger = new Logger(NotificationService.name);

    constructor(
        private readonly repository: NotificationRepository,
        @Optional() private readonly eventEmitter?: EventEmitter2,
        // Attention controls (AW-13) — decides whether a row is written
        // silently (the user turned in-app off for its event). Optional so
        // every context that builds this service without it keeps writing
        // loud rows exactly as before.
        @Optional() private readonly subscriptionResolver?: UserNotificationSubscriptionService,
    ) {}

    /**
     * Emit the multi-channel fanout event. No-op when EventEmitter2 isn't
     * wired (e.g. in v1 unit tests that don't import EventEmitterModule).
     * Producer methods invoke this AFTER successfully writing the in-app
     * row so a fanout failure can never block the v1 path.
     */
    private async dispatchFanout(payload: NotificationFanoutEvent): Promise<void> {
        if (!this.eventEmitter) return;
        try {
            this.eventEmitter.emit(NOTIFICATION_FANOUT_EVENT, payload);
        } catch (err) {
            this.logger.warn(
                `Notifications v2 fanout emission failed for user=${payload.userId} event=${payload.eventKey}: ${String(err)}`,
            );
        }
    }

    /**
     * Security: strip HTML angle brackets from user-supplied label strings before
     * embedding them into notification message text. This is a defence-in-depth
     * measure; the primary XSS guard lives in the frontend renderer. Uses the
     * shared sanitizeName helper (100-char cap, removes control chars/newlines)
     * and additionally removes < and > to neutralise any residual HTML payloads.
     */
    private sanitizeLabel(value: string): string {
        return sanitizeName(value).replace(/[<>]/g, '');
    }

    /**
     * Security: cap error-message strings at 500 characters before storing
     * them in notifications. AI provider SDKs can embed endpoint URLs, request
     * IDs, or stack traces in error messages; truncating limits accidental
     * information leakage while still giving users actionable context.
     * Credential-shaped tokens (API keys, JWTs, PEM blocks, …) are redacted
     * BEFORE the length cap so a leaked secret can neither survive intact nor
     * be split by truncation into a partially-leaked prefix.
     */
    private sanitizeErrorMessage(value: string): string {
        return sanitizeDescription(redactSecrets(value).cleaned, 500);
    }

    /**
     * Create a new notification for a user.
     *
     * Deduplication contract (when `dto.deduplicationKey` is set):
     * - Looks up an existing notification by `(userId, deduplicationKey)`.
     *   If one exists AND is **not dismissed**, returns it untouched —
     *   the new dto is silently discarded.
     * - A dismissed one keeps its key as well and still holds the slot,
     *   until the cleanup deletes it. Producers whose condition can come
     *   back pass `renewWhenDismissed` (see `writeInApp`) or put the
     *   period into the key.
     * - Race-condition guard: if two requests slip past the lookup at
     *   the same time, the second `INSERT` hits a UNIQUE constraint on
     *   `(userId, deduplicationKey)` and we re-fetch + return the
     *   first writer's row. Detected per-engine via
     *   {@link isUniqueConstraintError} (PG `23505`, MySQL
     *   `ER_DUP_ENTRY`, SQLite `SQLITE_CONSTRAINT`). **This contract
     *   relies on the DB constraint existing** — if a migration ever
     *   drops it, concurrent creates will silently duplicate.
     *
     * Without a `deduplicationKey`, every call writes a new row.
     */
    async create(dto: CreateNotificationDto): Promise<Notification> {
        return (await this.writeInApp(dto)).notification;
    }

    /**
     * {@link create} plus the one fact its return value hides: whether THIS
     * call inserted the row, or handed back one an earlier call had already
     * written under the same deduplication key.
     *
     * A producer that also fans the notification out to email/push needs the
     * difference. `create()` is retry-safe by design — the second call is a
     * no-op that returns the first row — but an unconditional fanout after it
     * is not: the retry would ring the owner a second time for a single
     * event. Producers whose fanout must happen exactly once per
     * deduplication key branch on `created`.
     *
     * Attention controls (AW-13): when `dto.eventKey` is set and the user's
     * own choice for that event leaves in-app out, the row is written with
     * `isSilent = true`. Persistent rows are never silent. Any failure while
     * resolving the choice writes a normal row — the in-app record is the
     * floor and a routing fault can never take it away.
     *
     * `renewWhenDismissed`: a dismissed row keeps its key, and the database
     * allows one row per key, so nothing new can be written until the cleanup
     * deletes it. A producer whose condition can come back takes the key away
     * from the dismissed row first. Producers of one-off facts leave it out:
     * for them the kept key is what stops a retry from ringing again.
     *
     * `restMs`: a condition that can be met again at any moment is told again
     * only when the dismissed notification is at least this old.
     */
    private async writeInApp(
        dto: CreateNotificationDto,
        options: InAppOptions = {},
    ): Promise<{ notification: Notification; created: boolean }> {
        // Check deduplication - if a notification with this key already exists and isn't dismissed, return it
        if (dto.deduplicationKey) {
            const existing = await this.repository.findByDeduplicationKey(
                dto.userId,
                dto.deduplicationKey,
            );
            if (existing && !existing.isDismissed) {
                this.logger.debug(
                    `Notification with deduplication key ${dto.deduplicationKey} already exists`,
                );
                return { notification: existing, created: false };
            }
            if (existing && mayRenew(existing, options)) {
                await this.repository.releaseDeduplicationKey(dto.userId, dto.deduplicationKey, {
                    onlyDismissed: true,
                });
            }
        }

        const toWrite = (await this.resolveSilent(dto)) ? { ...dto, isSilent: true } : dto;

        try {
            const notification = await this.repository.create(toWrite);

            this.logger.log(
                `Created notification ${notification.id} for user ${dto.userId}: ${dto.title}`,
            );

            return { notification, created: true };
        } catch (error) {
            // Handle race condition: another request created the notification between our check and insert
            if (dto.deduplicationKey && this.isUniqueConstraintError(error)) {
                this.logger.debug(
                    `Race condition detected for deduplication key ${dto.deduplicationKey}, fetching existing`,
                );
                const existing = await this.repository.findByDeduplicationKey(
                    dto.userId,
                    dto.deduplicationKey,
                );
                if (existing) {
                    return { notification: existing, created: false };
                }
            }
            throw error;
        }
    }

    /**
     * One notification, in the app and on the channels the person chose for its
     * event. Answers whether the person sees a new one in the app.
     */
    private async tell(
        dto: CreateNotificationDto & { eventKey: string },
        urgent: boolean,
    ): Promise<boolean> {
        const inApp = await this.writeInApp(dto);
        if (!inApp.created) return false;
        await this.dispatchFanout({
            userId: dto.userId,
            eventKey: dto.eventKey,
            title: dto.title,
            message: dto.message,
            actionUrl: dto.actionUrl,
            actionLabel: dto.actionLabel,
            text: readNotificationText(dto.metadata) ?? undefined,
            urgent,
        });
        return !inApp.notification.isSilent;
    }

    /**
     * For the events that are off until the person switches them on. Without
     * an answer the event stays off: nobody is told what they did not ask for.
     */
    private async isSwitchedOn(userId: string, eventKey: string): Promise<boolean> {
        if (!this.subscriptionResolver) {
            return false;
        }
        try {
            return await this.subscriptionResolver.isSwitchedOn(userId, eventKey);
        } catch (err) {
            this.logger.warn(
                `Notification choice lookup failed for user=${userId} event=${eventKey}; not told: ${String(err)}`,
            );
            return false;
        }
    }

    private async resolveSilent(dto: CreateNotificationDto): Promise<boolean> {
        if (dto.isPersistent || !dto.eventKey || !this.subscriptionResolver) {
            return false;
        }
        try {
            return !(await this.subscriptionResolver.isInAppSelected(dto.userId, dto.eventKey));
        } catch (err) {
            this.logger.warn(
                `In-app choice lookup failed for user=${dto.userId} event=${dto.eventKey}; writing a normal notification: ${String(err)}`,
            );
            return false;
        }
    }

    /**
     * Check if error is a unique constraint violation
     */
    private isUniqueConstraintError(error: unknown): boolean {
        if (error && typeof error === 'object' && 'code' in error) {
            const code = (error as { code: string }).code;
            // PostgreSQL: 23505, MySQL: ER_DUP_ENTRY (1062), SQLite: SQLITE_CONSTRAINT (19), which
            // better-sqlite3 reports by its extended name
            return (
                code === '23505' ||
                code === 'ER_DUP_ENTRY' ||
                code === 'SQLITE_CONSTRAINT' ||
                code === 'SQLITE_CONSTRAINT_UNIQUE'
            );
        }
        return false;
    }

    /**
     * Get notifications for a user with optional filtering
     */
    async getNotifications(
        userId: string,
        options?: NotificationQueryOptions,
    ): Promise<Notification[]> {
        return await this.repository.findByUserId(userId, options);
    }

    /**
     * Get unread notification count for a user
     */
    async getUnreadCount(userId: string): Promise<number> {
        return await this.repository.getUnreadCount(userId);
    }

    /**
     * Mark a notification as read
     */
    async markAsRead(userId: string, notificationId: string): Promise<void> {
        const notification = await this.repository.findByIdAndUserId(notificationId, userId);
        if (!notification) {
            throw new BadRequestException('Notification not found');
        }

        await this.repository.markAsRead(notificationId);
        this.logger.debug(`Marked notification ${notificationId} as read`);
    }

    /**
     * Mark all notifications as read for a user
     */
    async markAllAsRead(userId: string): Promise<void> {
        await this.repository.markAllAsRead(userId);
        this.logger.debug(`Marked all notifications as read for user ${userId}`);
    }

    /**
     * Dismiss a notification (hides it from view)
     * Persistent notifications cannot be dismissed
     */
    async dismiss(userId: string, notificationId: string): Promise<void> {
        const notification = await this.repository.findByIdAndUserId(notificationId, userId);
        if (!notification) {
            throw new BadRequestException('Notification not found');
        }

        if (notification.isPersistent) {
            throw new BadRequestException(
                'Persistent notifications cannot be dismissed. Please resolve the underlying issue first.',
            );
        }

        await this.repository.dismiss(notificationId);
        this.logger.debug(`Dismissed notification ${notificationId}`);
    }

    /**
     * Get persistent (critical) notifications for a user
     * These are shown prominently in the UI (e.g., global banner)
     */
    async getPersistentNotifications(userId: string): Promise<Notification[]> {
        return await this.repository.getPersistentNotifications(userId);
    }

    /**
     * Clear a notification by its deduplication key
     * Useful when the underlying issue is resolved
     */
    async clearByDeduplicationKey(userId: string, deduplicationKey: string): Promise<void> {
        await this.repository.clearDeduplicationKey(userId, deduplicationKey);
        this.logger.debug(
            `Cleared notification with deduplication key ${deduplicationKey} for user ${userId}`,
        );
    }

    /** A new connection or a new token: the sign-in works again, also of a notice without a name. */
    async settleGitAuthExpired(userId: string, providerId: string): Promise<void> {
        await this.settle(userId, gitAuthExpiredKey(detectGitProvider(providerId)));
        await this.settle(userId, gitAuthExpiredKey(UNNAMED_GIT_PROVIDER));
    }

    /** The balance is above zero again. */
    async settleCreditsBalanceExhausted(userId: string): Promise<void> {
        await this.settle(userId, CREDITS_BALANCE_KEY);
    }

    /** An invoice was paid. The period may have moved on since the payment failed, so any period. */
    async settlePaygPastDue(userId: string): Promise<void> {
        await this.settleQuietly(PAYG_PAST_DUE_KEYS, () =>
            this.repository.settleDeduplicationKeysFrom(userId, PAYG_PAST_DUE_KEYS),
        );
    }

    /** A person resumed or cancelled the schedule. */
    async settleSchedulePaused(userId: string, workId: string): Promise<void> {
        await this.settle(userId, schedulePausedKey(workId));
    }

    /** Under the new cap of a Work these thresholds are no longer reached, whoever was told. */
    async settleWorkBudgetThresholds(
        budgetId: string,
        thresholds: readonly WorkBudgetThreshold[],
    ): Promise<void> {
        for (const threshold of thresholds) {
            await this.settleForEverybody(workBudgetThresholdKeys(budgetId, threshold));
        }
    }

    /** The budget was deleted. */
    async settleWorkBudget(budgetId: string): Promise<void> {
        await this.settleForEverybody(workBudgetKeys(budgetId));
    }

    private async settleForEverybody(keyStart: string): Promise<void> {
        await this.settleQuietly(keyStart, () =>
            this.repository.settleDeduplicationKeysOfEverybodyFrom(keyStart),
        );
    }

    /** The problem is solved: its notification leaves the bell, and the next case is told as new. */
    private async settle(userId: string, deduplicationKey: string): Promise<void> {
        await this.settleQuietly(deduplicationKey, () =>
            this.repository.settleDeduplicationKey(userId, deduplicationKey),
        );
    }

    /** Never throws: what solved the problem has happened, and must not fail over a notification. */
    private async settleQuietly(key: string, settle: () => Promise<void>): Promise<void> {
        try {
            await settle();
        } catch (error) {
            this.logger.warn(`The solved notification ${key} stays open: ${String(error)}`);
        }
    }

    async notifyAiCreditsDepleted(
        userId: string,
        provider: string,
        errorMessage?: string,
    ): Promise<void> {
        const sentences: NotificationSentences = {
            title: 'aiCreditsDepleted',
            action: 'addCredits',
            values: { provider: providerValue(provider, 'aiProvider') },
        };
        let words = writeNotification({ ...sentences, message: 'aiCreditsDepleted' });
        if (errorMessage) {
            words = writeNotification(sentences, errorMessage);
        }
        // Nobody tells the platform that credits were bought at the provider, so the person puts it away.
        const inApp = await this.writeInApp(
            {
                eventKey: 'ai_credits_depleted',
                userId,
                type: NotificationType.ERROR,
                category: NotificationCategory.AI_CREDITS,
                title: words.title,
                message: words.message,
                actionUrl: AI_SETTINGS_PATH,
                actionLabel: words.actionLabel,
                metadata: { text: words.text },
                deduplicationKey: `ai_credits_depleted_${provider.toLowerCase()}`,
            },
            { renewWhenDismissed: true, restMs: PROVIDER_ERROR_REST_MS },
        );
        await this.dispatchFanout({
            userId,
            eventKey: 'ai_credits_depleted',
            deduplicated: !inApp.created,
            title: words.title,
            message: words.message,
            actionUrl: AI_SETTINGS_PATH,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: true,
        });
    }

    /**
     * Pricing Wave 9 M2 — platform credits balance could not cover a
     * run's metered spend. Emitted by the run-cost settlement when a
     * CONSUMPTION debit comes back insufficient (a zero-or-partial debit
     * was recorded per the billing PRD policy; the run itself is never
     * failed). Category reuses AI_CREDITS — the nearest existing
     * billing-shaped category (no BILLING category exists yet).
     */
    async notifyCreditsBalanceExhausted(args: {
        userId: string;
        runId: string;
        requiredCredits: number;
        balanceCredits: number;
    }): Promise<void> {
        const balance = Math.max(0, Math.trunc(args.balanceCredits));
        const words = writeNotification({
            title: 'creditsBalanceExhausted',
            message: 'creditsBalanceExhausted',
            action: 'topUpCredits',
            values: {
                needed: { number: Math.trunc(args.requiredCredits) },
                balance: { number: balance },
            },
        });
        const inApp = await this.writeInApp({
            eventKey: 'credits_balance_exhausted',
            userId: args.userId,
            type: NotificationType.ERROR,
            category: NotificationCategory.AI_CREDITS,
            title: words.title,
            message: words.message,
            actionUrl: BILLING_SETTINGS_PATH,
            actionLabel: words.actionLabel,
            isPersistent: true,
            metadata: {
                runId: args.runId,
                requiredCredits: Math.trunc(args.requiredCredits),
                balanceCredits: balance,
                text: words.text,
            },
            deduplicationKey: CREDITS_BALANCE_KEY,
        });
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: 'credits_balance_exhausted',
            deduplicated: !inApp.created,
            title: words.title,
            message: words.message,
            actionUrl: BILLING_SETTINGS_PATH,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: true,
        });
    }

    /**
     * Billing spec FR-20 — pay-as-you-go usage reached 80% / 100% of the
     * owner's monthly cap. At 100% new runs are parked until the cap is
     * raised, a pack is bought, or the cycle rolls. One notification per
     * threshold per cycle (the caller latches on the billing profile).
     */
    async notifyPaygCapThreshold(args: {
        userId: string;
        percent: 80 | 100;
        usedCredits: number;
        capCredits: number;
        periodEnd: Date | null;
    }): Promise<void> {
        const used = Math.max(0, Math.trunc(args.usedCredits));
        const cap = Math.max(0, Math.trunc(args.capCredits));
        const reached = args.percent >= 100;
        const cycleKey = args.periodEnd?.toISOString().slice(0, 10) ?? 'unknown-period';
        let headline: NotificationSentences['title'] = 'paygNear';
        let sentence: NotificationSentences['message'] = 'paygNear';
        const values: Record<string, NotificationTextValue> = {
            percent: { percent: args.percent },
            used: { number: used },
            cap: { number: cap },
        };
        if (args.periodEnd) {
            sentence = 'paygNearUntil';
            values.date = { date: cycleKey };
        }
        if (reached) {
            headline = 'paygReached';
            sentence = 'paygReached';
        }
        if (reached && args.periodEnd) {
            sentence = 'paygReachedUntil';
        }
        const words = writeNotification({
            title: headline,
            message: sentence,
            action: 'managePayg',
            values,
        });
        const inApp = await this.writeInApp({
            eventKey: `payg_cap_${args.percent}`,
            userId: args.userId,
            type: reached ? NotificationType.WARNING : NotificationType.INFO,
            category: NotificationCategory.AI_CREDITS,
            title: words.title,
            message: words.message,
            actionUrl: '/settings/billing',
            actionLabel: words.actionLabel,
            isPersistent: reached,
            metadata: {
                percent: args.percent,
                usedCredits: used,
                capCredits: cap,
                text: words.text,
            },
            deduplicationKey: `payg_cap_${args.percent}_${cycleKey}`,
        });
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: `payg_cap_${args.percent}`,
            deduplicated: !inApp.created,
            title: words.title,
            message: words.message,
            actionUrl: '/settings/billing',
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: reached,
        });
    }

    /**
     * Billing spec FR-21 — a pay-as-you-go invoice could not be collected.
     * Overflow is suspended until it is paid (the portal link recovers it).
     */
    async notifyPaygPastDue(args: {
        userId: string;
        amountCents: number | null;
        /**
         * End of the cycle this failure belongs to. Same re-arming reason as
         * the cap notice above: a PERSISTENT row cannot be dismissed and
         * `create()` returns the existing row for a live
         * `(userId, deduplicationKey)` pair, so a FIXED key announces dunning
         * once per account — ever. A second failed invoice, a month later,
         * would be silent.
         */
        periodEnd?: Date | null;
    }): Promise<void> {
        let sentence: NotificationSentences['message'] = 'paygPastDue';
        if (typeof args.amountCents === 'number') {
            sentence = 'paygPastDueAmount';
        }
        const words = writeNotification({
            title: 'paygPastDue',
            message: sentence,
            action: 'fixPayment',
            values: { amount: { cents: args.amountCents ?? 0, currency: 'usd' } },
        });
        const inApp = await this.writeInApp({
            eventKey: 'payg_past_due',
            userId: args.userId,
            type: NotificationType.ERROR,
            category: NotificationCategory.AI_CREDITS,
            title: words.title,
            message: words.message,
            actionUrl: '/settings/billing',
            actionLabel: words.actionLabel,
            isPersistent: true,
            metadata: { amountCents: args.amountCents, text: words.text },
            deduplicationKey: `${PAYG_PAST_DUE_KEYS}${
                args.periodEnd?.toISOString().slice(0, 10) ?? 'unknown-period'
            }`,
        });
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: 'payg_past_due',
            deduplicated: !inApp.created,
            title: words.title,
            message: words.message,
            actionUrl: '/settings/billing',
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: true,
        });
    }

    /**
     * Trial-ending reminder (2026-10 repricing: 90-day Cloud trial). Writes the in-app row and
     * answers whether THIS call created it, so the caller sends the reminder EMAIL exactly once per
     * `(subscription, lead)` — a webhook re-delivery or a second sweep tick finds the row and
     * sends nothing. No `eventKey`: the email is sent by the billing reminder itself (it is
     * transactional, like an invoice), not by the preference-driven fanout.
     */
    async notifyTrialEnding(args: {
        userId: string;
        subscriptionId: string;
        lead: '7d' | '3d';
        planName: string;
        trialEnd: Date;
    }): Promise<boolean> {
        const dateLabel = args.trialEnd.toISOString().slice(0, 10);
        const deduplicationKey = `trial_ending_${args.subscriptionId}_${args.lead}`;
        // Once per (subscription, lead) EVER — unlike the generic dedup, a dismissed reminder does
        // not re-arm: the 7-day pass looks at the same trial on several consecutive days.
        if (await this.repository.findByDeduplicationKey(args.userId, deduplicationKey)) {
            return false;
        }
        const words = writeNotification({
            title: 'trialEnding',
            message: 'trialEnding',
            action: 'manageBilling',
            values: { plan: this.sanitizeLabel(args.planName), date: { date: dateLabel } },
        });
        const inApp = await this.writeInApp({
            userId: args.userId,
            type: NotificationType.WARNING,
            category: NotificationCategory.SUBSCRIPTION,
            title: words.title,
            message: words.message,
            actionUrl: '/settings/billing',
            actionLabel: words.actionLabel,
            metadata: {
                subscriptionId: args.subscriptionId,
                lead: args.lead,
                trialEnd: dateLabel,
                text: words.text,
            },
            deduplicationKey,
        });
        return inApp.created;
    }

    async notifyAiProviderError(
        userId: string,
        provider: string,
        errorMessage: string,
    ): Promise<void> {
        // Security: cap error message to 500 chars to prevent AI provider SDK
        // details (URLs, request IDs, stack traces) from leaking into stored notifications.
        const words = writeNotification({
            title: 'aiProviderError',
            message: 'aiProviderError',
            action: 'checkSettings',
            values: {
                provider: providerValue(provider, 'aiProvider'),
                error: this.sanitizeErrorMessage(errorMessage),
            },
        });
        await this.tellAiProviderError(
            userId,
            words,
            `ai_provider_error_${provider.toLowerCase()}`,
        );
    }

    /**
     * The provider answers again by itself, so there is nothing to buy or to mend. A key of its own:
     * an open one never hides that the provider refuses the person's key later on.
     */
    async notifyAiProviderBusy(userId: string, provider: string): Promise<void> {
        const words = writeNotification({
            title: 'aiProviderError',
            message: 'aiProviderBusy',
            action: 'checkSettings',
            values: { provider: providerValue(provider, 'aiProvider') },
        });
        await this.tellAiProviderError(userId, words, `ai_provider_busy_${provider.toLowerCase()}`);
    }

    private async tellAiProviderError(
        userId: string,
        words: WrittenNotification,
        deduplicationKey: string,
    ): Promise<void> {
        const inApp = await this.writeInApp(
            {
                eventKey: 'ai_provider_error',
                userId,
                type: NotificationType.ERROR,
                category: NotificationCategory.AI_CREDITS,
                title: words.title,
                message: words.message,
                actionUrl: AI_SETTINGS_PATH,
                actionLabel: words.actionLabel,
                metadata: { text: words.text },
                deduplicationKey,
            },
            { renewWhenDismissed: true, restMs: PROVIDER_ERROR_REST_MS },
        );
        await this.dispatchFanout({
            userId,
            eventKey: 'ai_provider_error',
            deduplicated: !inApp.created,
            title: words.title,
            message: words.message,
            actionUrl: AI_SETTINGS_PATH,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: false,
        });
    }

    async notifyGenerationAccountError(
        userId: string,
        workId: string,
        workName: string,
        errorMessage: string,
    ): Promise<void> {
        // Security: strip HTML from user-supplied work name (defence-in-depth vs XSS)
        // and cap error message to prevent internal detail leakage.
        const words = writeNotification({
            title: 'generationFailed',
            message: 'generationFailedCause',
            action: 'viewWork',
            values: {
                work: this.sanitizeLabel(workName),
                error: this.sanitizeErrorMessage(errorMessage),
            },
        });
        const inApp = await this.writeInApp(
            {
                eventKey: 'generation_error',
                userId,
                type: NotificationType.ERROR,
                category: NotificationCategory.GENERATION,
                title: words.title,
                message: words.message,
                actionUrl: `/works/${workId}`,
                actionLabel: words.actionLabel,
                metadata: { workId, workName, text: words.text },
                deduplicationKey: generationCauseKey(workId),
            },
            { renewWhenDismissed: true },
        );
        await this.dispatchFanout({
            userId,
            eventKey: 'generation_error',
            deduplicated: !inApp.created,
            title: words.title,
            message: words.message,
            actionUrl: `/works/${workId}`,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: false,
        });
    }

    /**
     * A generation, an import or a scheduled source update stopped on an error
     * the platform has no message of its own for. The raw error text stays out:
     * the Work page does not show it either, and this message can leave the
     * platform through a channel.
     *
     * One notification per Work until it is dismissed or a run succeeds
     * ({@link settleGenerationFailure}), and none while one with the cause is
     * still open. The fanout goes out together with the
     * new row only, so a schedule that keeps failing does not post to the
     * person's channels on every run.
     */
    async notifyGenerationFailed(args: {
        userId: string;
        workId: string;
        workName: string;
        operation?: GenerationOperation;
    }): Promise<void> {
        const withCause = await this.repository.findByDeduplicationKey(
            args.userId,
            generationCauseKey(args.workId),
        );
        if (withCause && !withCause.isDismissed) return;

        const words = writeNotification({
            ...GENERATION_FAILURE_SENTENCES[args.operation ?? 'generation'],
            action: 'viewWork',
            values: { work: this.sanitizeLabel(args.workName) },
        });
        const actionUrl = `/works/${args.workId}`;
        const inApp = await this.writeInApp(
            {
                eventKey: 'generation_error',
                userId: args.userId,
                type: NotificationType.ERROR,
                category: NotificationCategory.GENERATION,
                title: words.title,
                message: words.message,
                actionUrl,
                actionLabel: words.actionLabel,
                metadata: { workId: args.workId, workName: args.workName, text: words.text },
                deduplicationKey: generationFailureKey(args.workId),
            },
            { renewWhenDismissed: true },
        );
        if (!inApp.created) return;
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: 'generation_error',
            title: words.title,
            message: words.message,
            actionUrl,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: false,
        });
    }

    /**
     * A run of the Work succeeded. The notification about an earlier failure
     * stays in the bell, and the next failure is told as a new one.
     */
    async settleGenerationFailure(userId: string, workId: string): Promise<void> {
        await this.repository.releaseDeduplicationKey(userId, generationCauseKey(workId));
        await this.repository.releaseDeduplicationKey(userId, generationFailureKey(workId));
    }

    /** A generation, an import or a scheduled source update succeeded. Off until switched on. */
    async notifyWorkGenerationFinished(args: {
        userId: string;
        workId: string;
        workName: string;
        operation?: GenerationOperation;
    }): Promise<void> {
        const isOn = await this.isSwitchedOn(args.userId, 'work_generation_finished');
        if (!isOn) return;
        const words = writeNotification({
            ...GENERATION_FINISHED_SENTENCES[args.operation ?? 'generation'],
            action: 'viewWork',
            values: { work: this.sanitizeLabel(args.workName) },
        });
        await this.tell(
            {
                eventKey: 'work_generation_finished',
                userId: args.userId,
                type: NotificationType.SUCCESS,
                category: NotificationCategory.GENERATION,
                title: words.title,
                message: words.message,
                actionUrl: `/works/${args.workId}`,
                actionLabel: words.actionLabel,
                metadata: { workId: args.workId, workName: args.workName, text: words.text },
            },
            false,
        );
    }

    async notifySchedulePaused(
        userId: string,
        workId: string,
        workName: string,
        reason: string,
    ): Promise<void> {
        // Security: strip HTML from user-supplied work name (defence-in-depth vs XSS).
        const words = writeNotification({
            title: 'schedulePaused',
            message: 'schedulePaused',
            action: 'viewSchedule',
            values: { work: this.sanitizeLabel(workName), reason },
        });
        const inApp = await this.writeInApp(
            {
                eventKey: 'schedule_paused',
                userId,
                type: NotificationType.WARNING,
                category: NotificationCategory.GENERATION,
                title: words.title,
                message: words.message,
                actionUrl: `/works/${workId}/generator/schedule`,
                actionLabel: words.actionLabel,
                metadata: { workId, workName, text: words.text },
                deduplicationKey: schedulePausedKey(workId),
            },
            { renewWhenDismissed: true },
        );
        await this.dispatchFanout({
            userId,
            eventKey: 'schedule_paused',
            deduplicated: !inApp.created,
            title: words.title,
            message: words.message,
            actionUrl: `/works/${workId}/generator/schedule`,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: false,
        });
    }

    async notifyBudgetThresholdCrossed(args: {
        userId: string;
        workId: string;
        budgetId: string;
        threshold: WorkBudgetThreshold;
        scope: 'global' | 'plugin';
        pluginId?: string | null;
        currentSpendCents: number;
        capCents: number;
        currency: string;
        /** Start of the month the spend belongs to: every month is told on its own. */
        periodStart: Date;
    }): Promise<void> {
        const isError = args.threshold === '100' || args.threshold === 'overage';
        // Security: strip HTML from pluginId (defence-in-depth vs XSS in notification messages).
        let sentence: NotificationSentences['message'] = 'budgetWork';
        let scopeLabel = 'this Work';
        const plugin = this.sanitizeLabel(args.pluginId ?? '');
        if (args.scope === 'plugin' && plugin) {
            sentence = 'budgetPlugin';
            scopeLabel = `plugin '${plugin}'`;
        }
        // Attention controls (AW-13): the threshold-to-event-key mapping lives
        // here and nowhere else. The cap (or overage past it) is urgent; the
        // 75% and 90% crossings are a warning.
        const budgetEventKey = isError ? 'budget_threshold_reached' : 'budget_threshold_warning';
        const words = writeNotification(
            {
                title: BUDGET_TITLES[args.threshold],
                message: sentence,
                action: 'manageBudgets',
                values: {
                    percent: { percent: BUDGET_PERCENT[args.threshold] },
                    plugin,
                    spent: { cents: args.currentSpendCents, currency: args.currency },
                    cap: { cents: args.capCents, currency: args.currency },
                },
            },
            `${scopeLabel} has used ${args.currentSpendCents} / ${args.capCents} ${args.currency.toUpperCase()} cents this period.`,
        );
        // EW-602 review fix (Codex P2 + Greptile P1): per-Work page,
        // not the per-User /settings namespace.
        const actionUrl = `/works/${args.workId}/settings/budgets-usage`;
        const month = args.periodStart.toISOString().slice(0, 7);
        const inApp = await this.writeInApp({
            eventKey: budgetEventKey,
            userId: args.userId,
            type: isError ? NotificationType.ERROR : NotificationType.WARNING,
            category: NotificationCategory.AI_CREDITS,
            title: words.title,
            message: words.message,
            actionUrl,
            actionLabel: words.actionLabel,
            isPersistent: isError,
            metadata: {
                workId: args.workId,
                budgetId: args.budgetId,
                threshold: args.threshold,
                scope: args.scope,
                pluginId: args.pluginId,
                text: words.text,
            },
            deduplicationKey: `${workBudgetThresholdKeys(args.budgetId, args.threshold)}${month}_${args.capCents}`,
        });
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: budgetEventKey,
            title: words.title,
            message: words.message,
            actionUrl,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: isError,
            deduplicated: !inApp.created,
        });
    }

    /**
     * An account's own monthly cap (Settings, Work Agent, Account-wide budgets)
     * reached 80% or 100%. One notice per threshold per calendar month, however
     * many API replicas report it, and one more for each new amount of the cap.
     */
    async notifyAccountBudgetThreshold(args: {
        userId: string;
        threshold: 80 | 100;
        currentSpendCents: number;
        capCents: number;
        currency: string;
        allowOverage: boolean;
        periodStart: Date;
    }): Promise<void> {
        const reached = args.threshold === 100;
        const eventKey = reached ? 'budget_threshold_reached' : 'budget_threshold_warning';
        let headline: NotificationSentences['title'] = 'accountBudgetNear';
        if (reached) {
            headline = 'accountBudgetReached';
        }
        const words = writeNotification({
            title: headline,
            message: accountBudgetMessage(args),
            action: 'openAccountBudgets',
            values: {
                percent: { percent: args.threshold },
                spent: { cents: args.currentSpendCents, currency: args.currency },
                cap: { cents: args.capCents, currency: args.currency },
            },
        });
        const month = args.periodStart.toISOString().slice(0, 7);
        const inApp = await this.writeInApp({
            eventKey,
            userId: args.userId,
            type: NotificationType.WARNING,
            category: NotificationCategory.AI_CREDITS,
            title: words.title,
            message: words.message,
            actionUrl: ACCOUNT_BUDGET_SETTINGS_PATH,
            actionLabel: words.actionLabel,
            isPersistent: false,
            metadata: {
                scope: 'account',
                threshold: args.threshold,
                currentSpendCents: args.currentSpendCents,
                capCents: args.capCents,
                currency: args.currency,
                text: words.text,
            },
            deduplicationKey: `account_budget_${args.threshold}_${month}_${args.capCents}`,
        });
        await this.dispatchFanout({
            userId: args.userId,
            eventKey,
            title: words.title,
            message: words.message,
            actionUrl: ACCOUNT_BUDGET_SETTINGS_PATH,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: reached,
            deduplicated: !inApp.created,
        });
    }

    /**
     * State-aware sweeper (Wave 4 M6) — a run has been queued past the
     * configured bound and nobody knows.
     *
     * This is the plan's `agent_run.queued_too_long` attention event. It
     * is a WARNING, not an error: nothing was reaped, the run is still
     * queued, and the notification exists so a capacity problem is seen
     * instead of inferred from a board that stopped moving.
     *
     * Deduplicated per RUN, not per user: two stuck runs are two separate
     * facts. The sweeper additionally CAS-guards its flag write, so this
     * producer is reached at most once per run even across replicas.
     */
    async notifyAgentRunQueuedTooLong(args: {
        userId: string;
        runId: string;
        taskId?: string | null;
        waitedMinutes: number;
        queuedReason?: string | null;
    }): Promise<void> {
        // `queuedReason` is a machine token written by the platform, but
        // it is rendered inside the message, so it goes through the same
        // label sanitizer as every other interpolated value.
        const reason = this.sanitizeLabel(args.queuedReason ?? '');
        let sentence: NotificationSentences['message'] = 'runQueuedTooLong';
        if (reason) {
            sentence = 'runQueuedFor';
        }
        const words = writeNotification({
            title: 'runQueuedTooLong',
            message: sentence,
            action: 'viewSessions',
            values: { minutes: { number: args.waitedMinutes }, reason },
        });
        const actionUrl = '/agents/sessions?attention=1';
        const inApp = await this.writeInApp({
            eventKey: 'agent_run_queued_too_long',
            userId: args.userId,
            type: NotificationType.WARNING,
            category: NotificationCategory.AGENT,
            title: words.title,
            message: words.message,
            actionUrl,
            actionLabel: words.actionLabel,
            metadata: {
                runId: args.runId,
                taskId: args.taskId ?? null,
                waitedMinutes: args.waitedMinutes,
                queuedReason: args.queuedReason ?? null,
                text: words.text,
            },
            deduplicationKey: `agent_run_queued_too_long_${args.runId}`,
        });
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: 'agent_run_queued_too_long',
            deduplicated: !inApp.created,
            title: words.title,
            message: words.message,
            actionUrl,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: false,
        });
    }

    /**
     * Failing schedules (AW-10 FR-69) — a recurring Task failed several fires in a row. Sent once
     * per series of failures, and it opens the Task of the latest failed fire.
     */
    async notifyTaskScheduleFailing(args: TaskScheduleFailureNotice): Promise<void> {
        let sentence: NotificationSentences['message'] = 'repeatFailing';
        if (args.error) {
            sentence = 'repeatFailingError';
        }
        const words = writeNotification({
            title: 'repeatFailing',
            message: sentence,
            action: 'seeFailedRun',
            values: this.taskScheduleValues(args),
        });
        await this.sendTaskScheduleNotice(args, {
            words,
            actionUrl: `/tasks/${args.failedTaskId}`,
            deduplicationKey: `task_schedule_failing_${args.templateId}_${args.failedTaskId}`,
        });
    }

    /** Failing schedules (AW-10 FR-71) — the platform paused a recurring Task that kept failing. */
    async notifyTaskSchedulePaused(args: TaskScheduleFailureNotice): Promise<void> {
        let sentence: NotificationSentences['message'] = 'repeatPaused';
        if (args.error) {
            sentence = 'repeatPausedError';
        }
        const words = writeNotification({
            title: 'repeatPaused',
            message: sentence,
            action: 'openSchedules',
            values: this.taskScheduleValues(args),
        });
        await this.sendTaskScheduleNotice(args, {
            words,
            actionUrl: '/activity?view=schedules',
            deduplicationKey: `task_schedule_paused_${args.templateId}_${args.failedTaskId}`,
        });
    }

    private taskScheduleValues(args: TaskScheduleFailureNotice): NotificationSentences['values'] {
        return {
            schedule: this.sanitizeLabel(args.scheduleName),
            failures: { number: args.failures },
            limit: { number: args.pausesAfter },
            error: this.sanitizeErrorMessage(args.error ?? ''),
        };
    }

    private async sendTaskScheduleNotice(
        args: TaskScheduleFailureNotice,
        notice: { words: WrittenNotification; actionUrl: string; deduplicationKey: string },
    ): Promise<void> {
        const { words } = notice;
        const inApp = await this.writeInApp({
            eventKey: 'task_schedule_failing',
            userId: args.userId,
            type: NotificationType.WARNING,
            category: NotificationCategory.AGENT,
            title: words.title,
            message: words.message,
            actionUrl: notice.actionUrl,
            actionLabel: words.actionLabel,
            metadata: {
                taskId: args.templateId,
                failedTaskId: args.failedTaskId,
                failures: args.failures,
                text: words.text,
            },
            deduplicationKey: notice.deduplicationKey,
        });
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: 'task_schedule_failing',
            deduplicated: !inApp.created,
            title: words.title,
            message: words.message,
            actionUrl: notice.actionUrl,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: false,
        });
    }

    /**
     * A Goal's number could not be read several times in a row. One notice per Goal while it is
     * open; {@link clearGoalCheckFailing} takes it back once the number is read again.
     */
    async notifyGoalCheckFailing(args: {
        userId: string;
        goalId: string;
        goalTitle: string;
        failures: number;
        /** One of our own sentences, never the text of the source. */
        reason: NotificationPhrase;
    }): Promise<void> {
        const words = writeNotification({
            title: 'goalCheckFailing',
            message: 'goalCheckFailing',
            action: 'openGoal',
            values: {
                failures: { number: args.failures },
                goal: this.sanitizeLabel(args.goalTitle),
                reason: phrase(args.reason),
            },
        });
        const actionUrl = `/goals/${args.goalId}`;
        const inApp = await this.writeInApp(
            {
                eventKey: 'goal_check_failing',
                userId: args.userId,
                type: NotificationType.WARNING,
                category: NotificationCategory.AGENT,
                title: words.title,
                message: words.message,
                actionUrl,
                actionLabel: words.actionLabel,
                metadata: { goalId: args.goalId, failures: args.failures, text: words.text },
                deduplicationKey: goalCheckFailingKey(args.goalId),
            },
            { renewWhenDismissed: true },
        );
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: 'goal_check_failing',
            deduplicated: !inApp.created,
            title: words.title,
            message: words.message,
            actionUrl,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: false,
        });
    }

    async clearGoalCheckFailing(userId: string, goalId: string): Promise<void> {
        await this.repository.clearDeduplicationKey(userId, goalCheckFailingKey(goalId));
    }

    /**
     * An Agent finished a run it worked on by itself. Off until switched on.
     * The Agent's own summary stays out: it is model text, and this message
     * can leave the platform through a channel. A run that already made the
     * notification about its Task is not told a second time, unless In-app is
     * off for that one.
     */
    async notifyAgentRunFinished(args: {
        userId: string;
        runId: string;
        agentName: string;
    }): Promise<void> {
        const isOn = await this.isSwitchedOn(args.userId, 'agent_run_finished');
        if (!isOn) return;
        const aboutItsTask = await this.repository.findByDeduplicationKey(
            args.userId,
            agentTaskCompletedKey(args.runId),
        );
        if (aboutItsTask && !aboutItsTask.isSilent) return;
        const words = writeNotification({
            title: 'agentRunFinished',
            message: 'agentRunFinished',
            action: 'viewRun',
            values: { agent: this.sanitizeLabel(args.agentName) || phrase('anAgent') },
        });
        await this.tell(
            {
                eventKey: 'agent_run_finished',
                userId: args.userId,
                type: NotificationType.SUCCESS,
                category: NotificationCategory.AGENT,
                title: words.title,
                message: words.message,
                actionUrl: `/agents/activity/${args.runId}`,
                actionLabel: words.actionLabel,
                metadata: { runId: args.runId, text: words.text },
                deduplicationKey: `agent_run_finished_${args.runId}`,
            },
            false,
        );
    }

    /**
     * A failed run set the Mission to Failed, so its schedule does nothing any
     * more. The caller tells only the run that changed the status, which makes
     * it one notification per failure: the next one needs a resume first.
     *
     * `cause`: an error classification. The raw error text stays out.
     */
    async notifyMissionBlocked(args: {
        userId: string;
        missionId: string;
        missionTitle: string;
        cause?: string;
    }): Promise<void> {
        const words = writeNotification({
            title: 'missionBlocked',
            message: 'missionBlocked',
            action: 'viewMission',
            values: {
                mission: this.sanitizeLabel(args.missionTitle),
                cause: phrase(MISSION_BLOCKED_CAUSES[args.cause ?? ''] ?? 'lastRunFailed'),
            },
        });
        await this.tell(
            {
                eventKey: 'mission_blocked',
                userId: args.userId,
                type: NotificationType.ERROR,
                category: NotificationCategory.SYSTEM,
                title: words.title,
                message: words.message,
                actionUrl: `/missions/${args.missionId}`,
                actionLabel: words.actionLabel,
                metadata: {
                    missionId: args.missionId,
                    missionTitle: args.missionTitle,
                    text: words.text,
                },
            },
            true,
        );
    }

    /** Somebody other than the owner completed the Mission. */
    async notifyMissionCompleted(args: {
        userId: string;
        missionId: string;
        missionTitle: string;
        completedBy: string;
    }): Promise<void> {
        const words = writeNotification({
            title: 'missionCompleted',
            message: 'missionCompleted',
            action: 'viewMission',
            values: {
                by: this.sanitizeLabel(args.completedBy) || phrase('anIntegration'),
                mission: this.sanitizeLabel(args.missionTitle),
            },
        });
        await this.tell(
            {
                eventKey: 'mission_completed',
                userId: args.userId,
                type: NotificationType.SUCCESS,
                category: NotificationCategory.SYSTEM,
                title: words.title,
                message: words.message,
                actionUrl: `/missions/${args.missionId}`,
                actionLabel: words.actionLabel,
                metadata: {
                    missionId: args.missionId,
                    missionTitle: args.missionTitle,
                    text: words.text,
                },
            },
            false,
        );
    }

    /** A site is live after a deployment. One notification per deployment. */
    async notifyWorkPublished(args: {
        userId: string;
        workId: string;
        workName: string;
        deploymentId: string;
        url?: string | null;
    }): Promise<void> {
        let sentence: NotificationSentences['message'] = 'workPublished';
        if (args.url) {
            sentence = 'workPublishedAt';
        }
        const words = writeNotification({
            title: 'workPublished',
            message: sentence,
            action: 'viewDeployment',
            values: {
                work: this.sanitizeLabel(args.workName),
                url: sanitizeDescription(args.url ?? '', 300),
            },
        });
        await this.tell(
            {
                eventKey: 'work_published',
                userId: args.userId,
                type: NotificationType.SUCCESS,
                category: NotificationCategory.GENERATION,
                title: words.title,
                message: words.message,
                actionUrl: `/works/${args.workId}/deploy`,
                actionLabel: words.actionLabel,
                metadata: {
                    workId: args.workId,
                    workName: args.workName,
                    deploymentId: args.deploymentId,
                    url: args.url ?? null,
                    text: words.text,
                },
                deduplicationKey: `work_published_${args.deploymentId}`,
            },
            false,
        );
    }

    /**
     * An Agent moved a Task to review or to done. The Agent's own words stay
     * out, as in {@link notifyAgentRunFinished}.
     *
     * `runId`: the run that did it, when known.
     *
     * Answers whether the person sees a new notification in the app.
     */
    async notifyAgentTaskCompleted(args: {
        userId: string;
        taskId: string;
        taskTitle: string;
        waitsForReview: boolean;
        runId?: string | null;
    }): Promise<boolean> {
        let sentence: NotificationSentences['message'] = 'agentTaskCompleted';
        if (args.waitsForReview) {
            sentence = 'agentTaskForReview';
        }
        const words = writeNotification({
            title: 'agentTaskCompleted',
            message: sentence,
            action: 'openTask',
            values: { task: this.sanitizeLabel(args.taskTitle) },
        });
        const deduplicationKey = args.runId ? agentTaskCompletedKey(args.runId) : undefined;
        return this.tell(
            {
                eventKey: 'agent_task_completed',
                userId: args.userId,
                type: NotificationType.SUCCESS,
                category: NotificationCategory.AGENT,
                title: words.title,
                message: words.message,
                actionUrl: `/tasks/${args.taskId}`,
                actionLabel: words.actionLabel,
                metadata: { taskId: args.taskId, runId: args.runId ?? null, text: words.text },
                deduplicationKey,
            },
            false,
        );
    }

    /**
     * The run of an Agent on a Task ended in an error. `reason` is a phrase of
     * the platform's own: the raw error is on the run.
     */
    async notifyAgentTaskFailed(args: {
        userId: string;
        taskId: string;
        taskTitle: string;
        runId: string;
        agentName: string;
        reason: NotificationPhrase;
    }): Promise<void> {
        const words = writeNotification({
            title: 'agentTaskFailed',
            message: 'agentTaskFailed',
            action: 'openTask',
            values: {
                agent: this.sanitizeLabel(args.agentName) || phrase('anAgent'),
                task: this.sanitizeLabel(args.taskTitle),
                reason: phrase(args.reason),
            },
        });
        await this.tell(
            {
                eventKey: 'agent_task_failed',
                userId: args.userId,
                type: NotificationType.ERROR,
                category: NotificationCategory.AGENT,
                title: words.title,
                message: words.message,
                actionUrl: `/tasks/${args.taskId}`,
                actionLabel: words.actionLabel,
                metadata: { taskId: args.taskId, runId: args.runId, text: words.text },
                deduplicationKey: `agent_task_failed_${args.runId}`,
            },
            false,
        );
    }

    /**
     * An email arrived for an Agent. The subject stays out: a stranger wrote
     * it, and this message can leave the platform through a channel.
     */
    async notifyAgentInboundEmail(args: {
        userId: string;
        agentId: string;
        agentName: string;
        emailMessageId: string;
        from: string;
    }): Promise<void> {
        let sender = phrase('unknownSender');
        if (EMAIL_ADDRESS.test(args.from)) {
            sender = this.sanitizeLabel(args.from);
        }
        const words = writeNotification({
            title: 'agentEmail',
            message: 'agentEmail',
            action: 'readEmail',
            values: {
                sender,
                agent: this.sanitizeLabel(args.agentName) || phrase('oneOfYourAgents'),
            },
        });
        await this.tell(
            {
                eventKey: 'agent_inbound_email_received',
                userId: args.userId,
                type: NotificationType.INFO,
                category: NotificationCategory.AGENT,
                title: words.title,
                message: words.message,
                actionUrl: `/agents/${args.agentId}/inbox/${args.emailMessageId}`,
                actionLabel: words.actionLabel,
                metadata: {
                    agentId: args.agentId,
                    emailMessageId: args.emailMessageId,
                    text: words.text,
                },
                deduplicationKey: `agent_inbound_email_${args.emailMessageId}`,
            },
            false,
        );
    }

    /**
     * Judgment layer G3 — an agent gave up and a human has to decide.
     *
     * One notification per escalation record (the escalation store is
     * itself idempotent per `dedupKey`, and this dedup key mirrors it), so
     * a retried worker cannot spam the owner.
     */
    async notifyAgentEscalation(args: {
        userId: string;
        escalationId: string;
        reasonCode: string;
        summary: string;
        taskId?: string | null;
    }): Promise<void> {
        const words = writeNotification(
            { title: 'agentNeedsDecision', action: 'review' },
            sanitizeDescription(args.summary, 300),
        );
        const actionUrl = args.taskId ? `/tasks/${args.taskId}` : '/agents/sessions?attention=1';
        const inApp = await this.writeInApp({
            eventKey: 'agent_run_escalated',
            userId: args.userId,
            type: NotificationType.WARNING,
            category: NotificationCategory.AGENT,
            title: words.title,
            message: words.message,
            actionUrl,
            actionLabel: words.actionLabel,
            isPersistent: true,
            metadata: {
                escalationId: args.escalationId,
                reasonCode: args.reasonCode,
                taskId: args.taskId ?? null,
                text: words.text,
            },
            deduplicationKey: `agent_escalation_${args.escalationId}`,
        });
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: 'agent_run_escalated',
            deduplicated: !inApp.created,
            title: words.title,
            message: words.message,
            actionUrl,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: false,
        });
    }

    /**
     * Fleet local-runner fallback — a run that PREFERRED the owner's own
     * machine was handed to the platform runtime instead.
     *
     * Why this is a notification and not just a log line: the whole point
     * of choosing a local runner is that WHERE a run executes is
     * load-bearing (the checkout, the credentials, the GPU live there).
     * A silent relocation is therefore not a graceful degradation, it is
     * a changed outcome the owner has to be able to see — and the reason
     * ("your laptop was busy" vs "you have no runner enrolled") is what
     * tells them whether to wait, enrol another machine, or switch the
     * Work to `local-wait`.
     *
     * Dedup key is per (task, reason), so a Task retried in a loop while
     * a laptop is closed produces one notification rather than one per
     * attempt — but a DIFFERENT reason still gets through, because
     * "busy" becoming "offline" is news.
     */
    async notifyFleetRunnerFallback(args: {
        userId: string;
        taskId?: string | null;
        /**
         * Machine token — one of `FLEET_FALLBACK_REASONS`: `no-runners` |
         * `runners-offline` | `runners-busy` | `no-eligible-runners` |
         * `pinned-runner-offline` | `no-shell-command-runners`.
         */
        reason: string;
        /**
         * Runners that could have taken THIS job at decision time (0 when
         * none). Since self-build slice S this is the ELIGIBLE count —
         * the pinned node, or the nodes advertising the required tags —
         * which is the precise figure the copy can stand behind.
         */
        runnerCount: number;
        /** Every enrolled runner, when the count above is a subset of them. */
        fleetRunnerCount?: number;
        /** The node the Agent is pinned to, when the decision was taken against one. */
        pinnedNodeId?: string | null;
    }): Promise<void> {
        const safeReason = this.sanitizeLabel(args.reason);
        const fleetRunnerCount =
            typeof args.fleetRunnerCount === 'number' ? args.fleetRunnerCount : args.runnerCount;
        const safePinnedNodeId = args.pinnedNodeId ? this.sanitizeLabel(args.pinnedNodeId) : null;
        const detail =
            args.reason === 'no-runners'
                ? 'no local runner is enrolled'
                : args.reason === 'runners-offline'
                  ? 'your local runner is offline'
                  : args.reason === 'pinned-runner-offline'
                    ? 'the runner this Agent is pinned to is offline'
                    : args.reason === 'no-eligible-runners'
                      ? `none of your ${fleetRunnerCount} enrolled runner(s) can take this job (its pinned runner is gone, or no runner advertises the tools it requires)`
                      : args.reason === 'no-shell-command-runners'
                        ? 'this run has setup or acceptance-check commands and none of your connected runners allows shell commands (the machine owner can allow them with `ever-works-node policy --allow-shell-commands on`, then restart the node)'
                        : 'your local runner was busy';
        const title = 'Local runner fallback → cloud';
        const message =
            `A run that preferred your local runner ran in the cloud instead because ${detail}. ` +
            'Set the Work to "Local runner (wait for a free slot)" if it must run on your machine.';
        const actionUrl = '/settings/fleet';
        const inApp = await this.writeInApp({
            eventKey: 'fleet_runner_fallback',
            userId: args.userId,
            type: NotificationType.INFO,
            category: NotificationCategory.AGENT,
            title,
            message,
            actionUrl,
            actionLabel: 'View fleet',
            metadata: {
                taskId: args.taskId ?? null,
                reason: safeReason,
                runnerCount: args.runnerCount,
                fleetRunnerCount,
                pinnedNodeId: safePinnedNodeId,
            },
            deduplicationKey: `fleet_runner_fallback_${args.taskId ?? 'unknown'}_${safeReason}`,
        });
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: 'fleet_runner_fallback',
            deduplicated: !inApp.created,
            title,
            message,
            actionUrl,
            actionLabel: 'View fleet',
            urgent: false,
        });
    }

    /**
     * Sessions on computers (FL-05, spec FR-37 … FR-40, §5.9) — the three
     * session events, worded from the session's state and outcome:
     *
     *   needs-you — "<Who> needs you on <computer> — <prompt>"
     *   finished  — "<Who> finished on <computer> — <title>"
     *   failed    — "<Who> failed on <computer> — <reason>"
     *
     * One row per attention edge (the deduplication key IS the attention key,
     * CONTRACTS §5.2), so a replayed report never rings twice; the caller keeps
     * the 5 s per-subject window, the boundary rule and the silence of
     * interrupted / cancelled / shell sessions (they never call). The prompt
     * was redacted on the machine and is redacted again here; free text a
     * person typed never reaches a notification. Action: Open session.
     */
    async notifyFleetSession(args: {
        userId: string;
        event: 'needs-you' | 'finished' | 'failed';
        sessionId: string;
        attentionKey: string;
        who: string;
        nodeName: string;
        /** The prompt (needs-you), the title (finished) or the reason (failed). */
        text: string;
    }): Promise<void> {
        const text = sanitizeDescription(redactSecrets(args.text).cleaned, 300);
        const eventKey =
            args.event === 'needs-you'
                ? 'fleet_session_needs_you'
                : args.event === 'finished'
                  ? 'fleet_session_finished'
                  : 'fleet_session_failed';
        const sentences = SESSION_SENTENCES[args.event];
        const words = writeNotification({
            title: sentences.title,
            message: text ? sentences.withText : sentences.title,
            action: 'openSession',
            values: {
                who: this.sanitizeLabel(args.who) || phrase('aSession'),
                node: this.sanitizeLabel(args.nodeName) || phrase('aComputer'),
                text,
            },
        });
        const actionUrl = `/fleet/sessions/${encodeURIComponent(args.sessionId)}`;
        const type =
            args.event === 'failed'
                ? NotificationType.ERROR
                : args.event === 'finished'
                  ? NotificationType.SUCCESS
                  : NotificationType.WARNING;
        let inApp: { created: boolean };
        if (args.event === 'needs-you') {
            inApp = await this.writeInApp({
                eventKey: 'fleet_session_needs_you',
                userId: args.userId,
                type,
                category: NotificationCategory.AGENT,
                title: words.title,
                message: words.message,
                actionUrl,
                actionLabel: words.actionLabel,
                metadata: {
                    sessionId: args.sessionId,
                    attentionKey: args.attentionKey,
                    text: words.text,
                },
                deduplicationKey: `fleet_session:${args.attentionKey}`,
            });
        } else if (args.event === 'finished') {
            inApp = await this.writeInApp({
                eventKey: 'fleet_session_finished',
                userId: args.userId,
                type,
                category: NotificationCategory.AGENT,
                title: words.title,
                message: words.message,
                actionUrl,
                actionLabel: words.actionLabel,
                metadata: {
                    sessionId: args.sessionId,
                    attentionKey: args.attentionKey,
                    text: words.text,
                },
                deduplicationKey: `fleet_session:${args.attentionKey}`,
            });
        } else {
            inApp = await this.writeInApp({
                eventKey: 'fleet_session_failed',
                userId: args.userId,
                type,
                category: NotificationCategory.AGENT,
                title: words.title,
                message: words.message,
                actionUrl,
                actionLabel: words.actionLabel,
                metadata: {
                    sessionId: args.sessionId,
                    attentionKey: args.attentionKey,
                    text: words.text,
                },
                deduplicationKey: `fleet_session:${args.attentionKey}`,
            });
        }
        await this.dispatchFanout({
            userId: args.userId,
            eventKey,
            deduplicated: !inApp.created,
            title: words.title,
            message: words.message,
            actionUrl,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: args.event === 'needs-you',
        });
    }

    /** FL-05: the session's prompt was answered — its "needs you" notification is dismissed (S3). */
    async dismissFleetSession(userId: string, attentionKey: string): Promise<void> {
        await this.clearByDeduplicationKey(userId, `fleet_session:${attentionKey}`);
    }

    async notifyGitAuthExpired(userId: string, provider: string): Promise<void> {
        const words = writeNotification({
            title: 'gitAuthExpired',
            message: 'gitAuthExpired',
            action: 'reconnect',
            values: { provider: providerValue(provider, 'gitProvider') },
        });
        const inApp = await this.writeInApp({
            eventKey: 'git_auth_expired',
            userId,
            type: NotificationType.ERROR,
            category: NotificationCategory.SECURITY,
            title: words.title,
            message: words.message,
            actionUrl: GIT_SETTINGS_PATH,
            actionLabel: words.actionLabel,
            isPersistent: true,
            metadata: { text: words.text },
            deduplicationKey: gitAuthExpiredKey(provider),
        });
        await this.dispatchFanout({
            userId,
            eventKey: 'git_auth_expired',
            deduplicated: !inApp.created,
            title: words.title,
            message: words.message,
            actionUrl: GIT_SETTINGS_PATH,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: true,
        });
    }

    /**
     * Digest briefings (Wave 7) — in-app digest row + notifications-v2
     * channel fanout. `message` is the deterministic one-line summary
     * (capped like every other producer); the full markdown body rides
     * in `metadata.markdown` for richer renderers. Dedup key is
     * per-user+period+window-day so a re-run of the same cron window
     * updates nothing instead of stacking duplicates.
     */
    async notifyDigest(args: {
        userId: string;
        period: 'daily' | 'weekly';
        title: string;
        message: string;
        markdown?: string;
        deduplicationKey?: string;
    }): Promise<void> {
        const safeMessage = sanitizeDescription(args.message, 500);
        const metadata: Record<string, any> = { period: args.period };
        if (args.markdown) {
            // Defensive cap — markdown is composed from repository rows
            // (titles/summaries are user content) and stored as simple-json.
            metadata.markdown =
                args.markdown.length > 8000 ? args.markdown.slice(0, 8000) : args.markdown;
        }
        const inApp = await this.writeInApp({
            eventKey: 'digest_ready',
            userId: args.userId,
            type: NotificationType.INFO,
            category: NotificationCategory.DIGEST,
            title: args.title,
            message: safeMessage,
            actionUrl: '/activity',
            actionLabel: 'View activity',
            metadata,
            deduplicationKey: args.deduplicationKey ?? `digest_${args.period}`,
        });
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: 'digest_ready',
            deduplicated: !inApp.created,
            title: args.title,
            message: safeMessage,
            actionUrl: '/activity',
            actionLabel: 'View activity',
            urgent: false,
        });
    }

    /**
     * Memory consolidation cadence (memory upgrades M9) — in-app row +
     * notifications-v2 channel fanout announcing that a scheduled
     * consolidation pass produced something to review.
     *
     * Deliberately reuses the generic producer path (no new category, no
     * new transport): the message is the deterministic
     * "N promoted / M synthesized / K superseded" line and the action
     * link lands on the Memory page where Apply / the review queue live.
     * Dedup key is per-org+day, so a re-run of the same cron window
     * updates nothing instead of stacking duplicates.
     */
    async notifyMemoryConsolidation(args: {
        userId: string;
        organizationId: string;
        title: string;
        message: string;
        /** `dry-run` (preview only) or `propose` (documents landed for review). */
        mode: 'dry-run' | 'propose';
        metadata?: Record<string, unknown>;
        deduplicationKey?: string;
    }): Promise<void> {
        const safeMessage = sanitizeDescription(args.message, 500);
        const actionUrl = '/memory';
        const inApp = await this.writeInApp({
            eventKey: 'memory_consolidation_ready',
            userId: args.userId,
            type: NotificationType.INFO,
            category: NotificationCategory.SYSTEM,
            title: this.sanitizeLabel(args.title),
            message: safeMessage,
            actionUrl,
            actionLabel: 'Review memory',
            metadata: {
                organizationId: args.organizationId,
                mode: args.mode,
                ...(args.metadata ?? {}),
            },
            deduplicationKey:
                args.deduplicationKey ?? `memory_consolidation_${args.organizationId}`,
        });
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: 'memory_consolidation_ready',
            deduplicated: !inApp.created,
            title: args.title,
            message: safeMessage,
            actionUrl,
            actionLabel: 'Review memory',
            urgent: false,
        });
    }

    /**
     * Inbox (operator message center) — bell row + channel fanout for a
     * freshly-created inbox item, so the message reaches the human on
     * every channel they enabled (quiet hours / mutes are applied by the
     * fanout listener downstream, like every other producer here).
     *
     * One notification per item (`inbox_item_<id>` dedup key), so a
     * retried producer cannot ring twice. `question` items are urgent by
     * definition: a run is parked until the reply.
     *
     * The action URL carries `?id=` — the inbox page reads it and opens
     * THAT message. A bare `/inbox` link opens whatever happens to be
     * newest, so on a busy inbox the notification about item A lands the
     * human on item B; the deep-link plumbing exists on the page for
     * exactly this producer.
     */
    async notifyInboxItem(args: {
        userId: string;
        itemId: string;
        kind: 'question' | 'approval' | 'escalation' | 'notice';
        title: string;
        message: string;
        /** Told although the first notification about the item is still unread. */
        isReminder?: boolean;
    }): Promise<void> {
        const eventKeyByKind: Record<typeof args.kind, string> = {
            question: 'inbox_question',
            approval: 'inbox_approval_requested',
            escalation: 'inbox_escalation',
            notice: 'inbox_notice',
        };
        const urgent = args.kind === 'question';
        // Title/body originate from agents and system producers, but an
        // askHuman question is MODEL-authored — same sanitizer posture as
        // every other interpolated value in this file.
        const safeTitle = this.sanitizeLabel(args.title);
        const safeMessage = sanitizeDescription(args.message, 500);
        // The id is a generated uuid, but it is interpolated into a URL —
        // encode it rather than trusting the shape of a value that reaches
        // here through a producer input.
        const actionUrl = `/inbox?id=${encodeURIComponent(args.itemId)}`;
        const firstKey = `inbox_item_${args.itemId}`;
        const inApp = await this.writeInApp({
            eventKey: eventKeyByKind[args.kind],
            userId: args.userId,
            type: urgent ? NotificationType.WARNING : NotificationType.INFO,
            category: NotificationCategory.AGENT,
            title: safeTitle,
            message: safeMessage,
            actionUrl,
            actionLabel: 'Open inbox',
            metadata: { inboxItemId: args.itemId, kind: args.kind },
            deduplicationKey: args.isReminder ? `${firstKey}_reminder` : firstKey,
        });
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: eventKeyByKind[args.kind],
            deduplicated: !inApp.created,
            title: safeTitle,
            message: safeMessage,
            actionUrl,
            actionLabel: 'Open inbox',
            urgent,
        });
    }

    /**
     * Install requests from apps.ever.co (Ever Connect) — tell a platform admin
     * that an organization owner asked for a plugin to be installed into this
     * installation (`install`), or for one installed from such a request to be
     * removed (`remove`). The notice installs and removes nothing: the admin
     * answers in Settings → Ever Platform. One notice per request and kind
     * (deduplicated on the install id); {@link clearEverPlatformInstallRequest}
     * takes it back once the request is withdrawn or answered.
     *
     * Registered as `ever_platform_install_request` (in-app by default). The
     * payload names the listing's slug and the install id only.
     */
    async notifyEverPlatformInstallRequest(args: {
        userId: string;
        installId: string;
        listingSlug: string;
        kind: 'install' | 'remove';
    }): Promise<void> {
        const listing = this.sanitizeLabel(args.listingSlug);
        const title =
            args.kind === 'install'
                ? 'Install requested from apps.ever.co'
                : 'Removal requested from apps.ever.co';
        const message =
            args.kind === 'install'
                ? `Install requested from apps.ever.co: ${listing}. Nothing is installed until a platform admin approves it.`
                : `apps.ever.co asked to remove ${listing}. Nothing is removed unless a platform admin uninstalls it.`;
        const actionUrl = '/settings/ever-platform#install-requests';
        const inApp = await this.writeInApp({
            eventKey: 'ever_platform_install_request',
            userId: args.userId,
            type: NotificationType.INFO,
            category: NotificationCategory.SYSTEM,
            title,
            message,
            actionUrl,
            actionLabel: 'Review',
            metadata: { installId: args.installId, kind: args.kind },
            deduplicationKey: `ever_platform_install_${args.kind}_${args.installId}`,
        });
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: 'ever_platform_install_request',
            deduplicated: !inApp.created,
            title,
            message,
            actionUrl,
            actionLabel: 'Review',
            urgent: false,
        });
    }

    /** Take back the notices of one install request (it was withdrawn or answered). */
    async clearEverPlatformInstallRequest(userId: string, installId: string): Promise<void> {
        for (const kind of ['install', 'remove'] as const) {
            await this.repository.clearDeduplicationKey(
                userId,
                `ever_platform_install_${kind}_${installId}`,
            );
        }
    }

    /**
     * Shared view (AW-18) — the first time a freshly generated share link is
     * opened, tell the Workspace owner once. The caller has already claimed
     * the first view atomically, and the deduplication key carries the link's
     * rotation count, so a retried producer cannot ring twice for one link
     * while a regenerated link still notifies once more. "Once" covers the
     * fanout too: a retry that finds the row already filed emits no second
     * event, so the owner cannot be mailed twice for one opening.
     *
     * Registered as `shared_view_first_view` (in-app by default) so the
     * owner can route it to a channel from the preference matrix. The share
     * token is never part of the payload.
     */
    async notifySharedViewFirstView(args: {
        userId: string;
        sharedViewId: string;
        rotationCount: number;
    }): Promise<void> {
        const words = writeNotification({
            title: 'sharedViewOpened',
            message: 'sharedViewOpened',
            action: 'openSharing',
        });
        const actionUrl = '/settings/sharing';
        const { created } = await this.writeInApp({
            userId: args.userId,
            type: NotificationType.INFO,
            category: NotificationCategory.SYSTEM,
            title: words.title,
            message: words.message,
            actionUrl,
            actionLabel: words.actionLabel,
            metadata: { sharedViewId: args.sharedViewId, text: words.text },
            deduplicationKey: `shared_view_first_view_${args.sharedViewId}_${args.rotationCount}`,
        });
        // The row was already filed by an earlier call for this link and
        // rotation: this is a retry, and the fanout has already gone out.
        if (!created) return;
        await this.dispatchFanout({
            userId: args.userId,
            eventKey: 'shared_view_first_view',
            title: words.title,
            message: words.message,
            actionUrl,
            actionLabel: words.actionLabel,
            text: words.text,
            urgent: false,
        });
    }

    /**
     * Delete expired and old notifications
     * Should be called periodically by a cleanup job
     */
    async cleanup(): Promise<{ expired: number; dismissed: number; old: number }> {
        const expired = await this.repository.deleteExpired();
        const dismissed = await this.repository.deleteOlderThan({
            olderThanDays: 7,
            isDismissed: true,
        });
        const old = await this.repository.deleteOlderThan({
            olderThanDays: 30,
        });

        this.logger.log(
            `Notification cleanup: ${expired} expired, ${dismissed} dismissed (>7d), ${old} old (>30d)`,
        );

        return { expired, dismissed, old };
    }
}

function accountBudgetMessage(args: {
    threshold: 80 | 100;
    allowOverage: boolean;
}): NotificationSentences['message'] {
    if (args.allowOverage) {
        return 'accountBudgetOverage';
    }
    if (args.threshold === 80) {
        return 'accountBudgetNear';
    }
    return 'accountBudgetReached';
}
