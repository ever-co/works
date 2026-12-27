import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { InjectThrottlerStorage, type ThrottlerStorage } from '@nestjs/throttler';
import { NamedThrottleException } from '../../config/throttle-refusal';
import { addressPrefix, visitorNetwork } from '../../config/trust-proxy';
import { authThrottleOffForE2e } from '../../config/user-aware-throttler.guard';

export const GUEST_START_WINDOW_MS = 60 * 60 * 1000;
export const TOO_MANY_STARTS = 'too_many_starts';

const DEFAULT_STARTS_PER_HOUR = 5;
const DEFAULT_TRIES_PER_HOUR = 20;

type Environment = Record<string, string | undefined>;

/** Anything but a whole number above 0 gives the default: a typo never switches a limit off. */
function wholeNumberOr(value: string | undefined, fallback: number): number {
    const trimmed = value?.trim() ?? '';
    const parsed = Number(trimmed);
    const isUsable = /^\d+$/.test(trimmed) && Number.isSafeInteger(parsed) && parsed > 0;
    return isUsable ? parsed : fallback;
}

/** `ANONYMOUS_STARTS_PER_HOUR`: how many guest accounts one visitor may start in an hour. */
export function guestStartsPerHour(env: Environment = process.env): number {
    return wholeNumberOr(env.ANONYMOUS_STARTS_PER_HOUR, DEFAULT_STARTS_PER_HOUR);
}

/**
 * `ANONYMOUS_START_TRIES_PER_HOUR`: how often one address may ask in an hour, refused captchas
 * included. Never fewer than the starts, or they could not all be used.
 */
export function guestStartTriesPerHour(env: Environment = process.env): number {
    const tries = wholeNumberOr(env.ANONYMOUS_START_TRIES_PER_HOUR, DEFAULT_TRIES_PER_HOUR);
    return Math.max(tries, guestStartsPerHour(env));
}

/**
 * Counts the guest starts of a visitor once the captcha is accepted, in the throttler's own
 * storage, so all API pods share the count where they share the throttler's. The guard in front
 * counts every try. A visitor whose captcha expired five times has not started five guests.
 */
@Injectable()
export class GuestStartLimitService {
    private readonly logger = new Logger(GuestStartLimitService.name);

    constructor(@InjectThrottlerStorage() private readonly storage: ThrottlerStorage) {}

    /** Takes one start of this address: `null`, or the `429` to throw when none is left. */
    async take(address: string | null): Promise<NamedThrottleException | null> {
        if (authThrottleOffForE2e()) return null;

        const visitor = address ? visitorNetwork(address) : 'unknown';
        const key = createHash('sha256').update(`guest-start:${visitor}`).digest('hex');
        const count = await this.storage.increment(
            key,
            GUEST_START_WINDOW_MS,
            guestStartsPerHour(),
            GUEST_START_WINDOW_MS,
            'long',
        );
        if (!count.isBlocked) return null;

        const refusal = new NamedThrottleException(TOO_MANY_STARTS, count.timeToBlockExpire);
        this.logger.warn(
            `guest start refused: code=${TOO_MANY_STARTS} wait=${refusal.retryAfterSeconds}s from=${addressPrefix(address)}`,
        );
        return refusal;
    }
}
