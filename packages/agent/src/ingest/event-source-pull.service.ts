import { isDeepStrictEqual } from 'node:util';
import { Injectable, Logger, Optional } from '@nestjs/common';
import {
    EVENT_SOURCE_FAILURE_METADATA_KEY,
    EVENT_SOURCE_UNREAD_PARTS_METADATA_KEY,
    readEventSourceFailure,
    readEventSourceUnreadParts,
    type EventSourceFailure,
    type EventSourceFailureReason,
    type SourceBackfillStop,
    type SourceBackfillUnreadPart,
} from '@ever-works/contracts';
import type {
    EventSourceBackfillInput,
    EventSourceBackfillResult,
    EventSourceFailedPart,
    EventSourcePullInput,
    EventSourcePullResult,
    IEventSourcePlugin,
    IPlugin,
} from '@ever-works/plugin';
import {
    clampEventSourceBackfillDays,
    PLUGIN_CAPABILITIES,
    supportsEventSourceBackfill,
} from '@ever-works/plugin';
import { PluginRegistryService } from '../plugins/services/plugin-registry.service';
import { PluginSettingsService } from '../plugins/services/plugin-settings.service';
import { pluginLoadFailure } from '../plugins/services/plugin-operation.util';
import type { IngestCursor } from '../entities/ingest-cursor.entity';
import type { UserPluginEntity } from '../plugins/entities/user-plugin.entity';
import { UserPluginRepository } from '../plugins/repositories/user-plugin.repository';
import { eventSourceFailureReason } from './event-source-failure-reason';
import { EventIngestService } from './event-ingest.service';
import { IngestCursorRepository } from './ingest-cursor.repository';

export interface PullSourcesResult {
    /** Loaded event-source plugins visited. */
    sources: number;
    /** (plugin, user) pairs actually pulled. */
    pulled: number;
    /** `pullEvents` pages fetched across all pairs. */
    pages: number;
    /** New `ingested_events` rows written. */
    inserted: number;
    /** Envelopes dropped as duplicates by the dedupe insert. */
    duplicates: number;
    /** Envelopes rejected by the ingest floor (shape/size). */
    rejected: number;
    /** Envelopes dropped by the salience filter (0 when it is off). */
    filtered: number;
    /** (plugin, user) pairs that failed — never fail the batch. */
    errors: number;
}

/** Options for one out-of-band historical backfill run. */
export interface BackfillSourceOptions {
    /** ISO 8601 lower bound of the window to import. */
    since: string;
    /** ISO 8601 upper bound; the connector defaults it to "now". */
    until?: string;
    /** Continuation cursor from a previous `backfillSource` result. */
    cursor?: string;
    /** Pages this run may fetch before handing the cursor back. */
    pageBudget?: number;
}

export interface BackfillSourceResult {
    /** True when the plugin implements the optional `backfill()` method. */
    supported: boolean;
    /** `backfill()` pages fetched this run. */
    pages: number;
    /** New `ingested_events` rows written. */
    inserted: number;
    /** Envelopes dropped as duplicates by the dedupe insert. */
    duplicates: number;
    /** Envelopes rejected by the ingest floor (shape/size). */
    rejected: number;
    /** Envelopes dropped by the salience filter (0 when it is off). */
    filtered: number;
    /** True when the connector reported the window fully drained. */
    complete: boolean;
    /** Present when the budget ran out mid-window — pass back to resume. */
    nextCursor?: string;
    /** Why the source stopped answering. What was read before is kept, and `nextCursor` goes on there. */
    stoppedBy?: SourceBackfillStop;
    /** The parts this run could not read while it read the rest. */
    unreadParts: SourceBackfillUnreadPart[];
}

/** Whether `backfillSource()` can read anything for a person. */
export type BackfillAbility = 'supported' | 'not_supported' | 'not_enabled';

/**
 * Per-tick page budget for one (plugin, user) pair. A sweep larger
 * than this persists its continuation cursor and resumes next tick, so
 * a single noisy source can never monopolize the cron slot.
 */
export const EVENT_SOURCE_PULL_PAGE_BUDGET = 5;

/**
 * Per-run page budget for an out-of-band historical backfill. Higher
 * than the cron budget (a backfill is a deliberate, user-initiated
 * import, not a shared cron slot) but still bounded — the caller
 * resumes with the returned cursor.
 */
export const EVENT_SOURCE_BACKFILL_PAGE_BUDGET = 20;

/** `since` handed to a source that has never completed a sweep. */
const EPOCH_ISO = new Date(0).toISOString();

/** One odd answer is no proof: a long first read would lose its place. */
const REFUSALS_BEFORE_RESTART = 3;

/** These stop one part of a source; anything else that goes wrong stops the whole source. */
const REASONS_OF_ONE_PART: readonly EventSourceFailureReason[] = [
    'permission_missing',
    'not_a_member',
    'failed',
];

type PullOutcome = 'skipped' | 'stopped-midway' | 'complete';

/** What a connector threw at a pull, told apart from a failure of the code around it. */
class EventSourceCallError extends Error {
    constructor(readonly thrown: unknown) {
        super('The event source did not answer the pull');
    }
}

/** Some clients throw the answer of the service itself, a plain object with an `error` text. */
function textOf(thrown: unknown): string {
    if (thrown instanceof Error) return thrown.message;
    const answer = (thrown ?? {}) as { message?: unknown; error?: unknown };
    const text = answer.message ?? answer.error;
    return typeof text === 'string' ? text : String(thrown);
}

/**
 * The sources are read one after another, so a slow one keeps the people behind it waiting. After
 * this time no further page is begun: the next tick goes on from there.
 */
const NEW_PAGES_FOR_MS = 60_000;

/**
 * How long a source may take in all. Most clients wait for ever when a service takes the call and
 * never answers. It is longer than the time for new pages, because one page can stand for a hundred
 * requests.
 */
const SOURCE_TIME_LIMIT_MS = 120_000;

/**
 * A person waits for the answer of a backfill, and a gateway in between gives up after a minute. So
 * no new page is begun after the first time, and the page in hand is not waited for after the second.
 */
const BACKFILL_NEW_PAGES_FOR_MS = 25_000;
const BACKFILL_TIME_LIMIT_MS = 50_000;

/** How long a later pull still takes the answer of an earlier one instead of asking again. */
const LATE_ANSWER_COUNTS_FOR_MS = 600_000;

/** A page that was asked for, with an answer that is not read yet. */
interface OpenCall {
    input: EventSourcePullInput | EventSourceBackfillInput;
    askedAt: Date;
    answer: Promise<EventSourcePullResult>;
}

type BackfillPlugin = IEventSourcePlugin & Required<Pick<IEventSourcePlugin, 'backfill'>>;

class SourceTimeLimitError extends Error {
    constructor() {
        super(`Took longer than ${SOURCE_TIME_LIMIT_MS / 1000} seconds`);
        this.name = 'TimeoutError';
    }
}

function isTooLate(error: unknown): boolean {
    return error instanceof EventSourceCallError && error.thrown instanceof SourceTimeLimitError;
}

/** Neither needs a person: the next tick can ask for the same page again. */
function canGoOnNextTick(error: unknown): boolean {
    if (!(error instanceof EventSourceCallError)) return false;
    return isTooLate(error) || eventSourceFailureReason(error.thrown) === 'rate_limited';
}

function backfillStopOf(error: EventSourceCallError): SourceBackfillStop {
    const { thrown } = error;
    const isNotConfigured =
        thrown instanceof Error && thrown.name === 'EventSourceNotConfiguredError';
    return isNotConfigured ? 'not_configured' : eventSourceFailureReason(thrown);
}

/** Stops waiting for an answer, not the work behind it. */
function withinTimeLimit<T>(answer: Promise<T>, waitForMs: number): Promise<T> {
    let timer: NodeJS.Timeout;
    const limit = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new SourceTimeLimitError()), waitForMs);
    });
    return Promise.race([answer, limit]).finally(() => clearTimeout(timer));
}

/**
 * Event-ingest spine (Wave 8) — the PULL half of the
 * `event-ingest-tick` cron.
 *
 * `processBatch()` (EventIngestService) drains rows that already
 * landed; this service is what makes rows land for pull-model sources:
 * for every loaded `event-source` plugin it resolves the users who
 * enabled it (their `user_plugins` rows, confirmed through the same
 * `isPluginEnabledForScope` gate the facades use), resolves their
 * settings (4-level hierarchy, secrets included) and calls
 * `pullEvents` with the persisted per-(user, plugin) watermark +
 * continuation cursor (`ingest_cursors`).
 *
 * Sweep/watermark protocol:
 *   - `since` = the row's `watermark` (epoch when none — connectors
 *     interpret that as "first pull" and apply their own opt-in
 *     backfill window).
 *   - a sweep that exhausts the page budget persists `cursor` +
 *     `sweepStartedAt` and resumes next tick with the SAME watermark;
 *   - on completion the watermark advances to when the sweep STARTED
 *     (never "now"), so events landing mid-sweep are re-covered next
 *     tick — overlap is free, the pipeline dedupes on
 *     `(source, sourceEventId)`.
 *
 * `backfillSource()` is the out-of-band sibling: an explicit historical
 * window through the capability's optional `backfill()` method, with no
 * watermark side effects. See its doc for why the two are separate.
 *
 * Isolation: every (plugin, user) pair is pulled inside its own
 * try/catch — one broken connector (or one user's revoked credentials)
 * never stops the rest of the batch. `EventSourceNotConfiguredError`
 * is the expected quiet case (enabled but not yet configured) — debug,
 * not warn.
 *
 * What a person sees of a failure: the reason, the count and the dates stay in
 * the `metadata` of their plugin until a pull works again. The text of the
 * service only goes to the log. A source is never switched off for failing.
 *
 * The plugin-system dependencies are `@Optional()`: they are `@Global`
 * providers in the API process (the only place this service runs — the
 * cron reaches it over the trigger-internal RPC channel) but absent in
 * lean test bootstraps, where `pullSources()` degrades to a no-op.
 */
@Injectable()
export class EventSourcePullService {
    private readonly logger = new Logger(EventSourcePullService.name);

    /** By plugin and person. Only this process knows them: after a restart a page is asked for again. */
    private readonly openCalls = new Map<string, OpenCall>();

    constructor(
        private readonly eventIngestService: EventIngestService,
        private readonly cursorRepository: IngestCursorRepository,
        @Optional() private readonly registry?: PluginRegistryService,
        @Optional() private readonly settingsService?: PluginSettingsService,
        @Optional() private readonly userPluginRepository?: UserPluginRepository,
    ) {}

    /** Pull every enabled event-source plugin for every opted-in user. */
    async pullSources(pageBudget = EVENT_SOURCE_PULL_PAGE_BUDGET): Promise<PullSourcesResult> {
        this.forgetOldCalls();
        const result: PullSourcesResult = {
            sources: 0,
            pulled: 0,
            pages: 0,
            inserted: 0,
            duplicates: 0,
            rejected: 0,
            filtered: 0,
            errors: 0,
        };

        if (!this.registry || !this.settingsService || !this.userPluginRepository) {
            this.logger.debug('Plugin system not wired in this runtime — skipping source pull');
            return result;
        }

        const registered = this.registry.getByCapability(PLUGIN_CAPABILITIES.EVENT_SOURCE);
        for (const reg of registered) {
            if (reg.state !== 'loaded') continue;
            result.sources += 1;
            const pluginId = reg.plugin.id;

            let rows;
            try {
                rows = await this.userPluginRepository.findByPlugin(pluginId);
            } catch (error) {
                result.errors += 1;
                this.logger.warn(
                    `Could not list users for event-source plugin ${pluginId}: ${
                        error instanceof Error ? error.message : String(error)
                    }`,
                );
                continue;
            }

            for (const row of rows) {
                if (!row.enabled || !row.userId) continue;
                const pagesBefore = result.pages;
                try {
                    const enabled = await this.registry.isPluginEnabledForScope(
                        pluginId,
                        undefined,
                        row.userId,
                    );
                    if (!enabled) continue;
                    const outcome = await this.pullForUser(reg, pluginId, row, pageBudget, result);
                    if (outcome !== 'skipped') {
                        result.pulled += 1;
                        await this.forgetFailure(row, outcome);
                    }
                } catch (error) {
                    // Isolation contract: one (plugin, user) failure never
                    // stops the rest of the batch.
                    result.errors += 1;
                    const isServiceError = error instanceof EventSourceCallError;
                    const thrown = isServiceError ? error.thrown : error;
                    const message = `Event-source pull failed for ${pluginId} / user ${row.userId}: ${textOf(thrown)}`;
                    const notConfigured =
                        thrown instanceof Error && thrown.name === 'EventSourceNotConfiguredError';
                    if (notConfigured) {
                        this.logger.debug(message);
                        await this.forgetFailure(row, 'complete');
                    } else {
                        this.logger.warn(message);
                        const reason = isServiceError ? eventSourceFailureReason(thrown) : 'failed';
                        const readSomething = result.pages > pagesBefore;
                        await this.rememberFailure(row, reason, readSomething);
                    }
                }
            }
        }

        return result;
    }

    private forgetOldCalls(): void {
        const oldest = Date.now() - LATE_ANSWER_COUNTS_FOR_MS;
        for (const [source, call] of this.openCalls) {
            if (call.askedAt.getTime() <= oldest) this.openCalls.delete(source);
        }
    }

    /**
     * Asks for a page, or takes over the call of an earlier pull that asked for the same page and was
     * not waited for. A page that needs longer than the time limit gets through that way, and a
     * service that hangs is not asked again and again.
     */
    private callFor(
        source: string,
        input: OpenCall['input'],
        ask: () => Promise<EventSourcePullResult>,
    ): OpenCall {
        const open = this.openCalls.get(source);
        if (open && isDeepStrictEqual(open.input, input)) return open;

        const call = { input, askedAt: new Date(), answer: ask() };
        this.openCalls.set(source, call);
        return call;
    }

    /** Never throws: a failure that cannot be stored must not stop the other sources either. */
    private async rememberFailure(
        { userId, pluginId }: UserPluginEntity,
        reason: EventSourceFailureReason,
        readSomething: boolean,
    ): Promise<void> {
        const now = new Date().toISOString();
        const readJustNow = readSomething ? now : null;
        try {
            const lastCompletePull = await this.lastCompletePull(userId, pluginId);
            await this.userPluginRepository!.changeMetadata(userId, pluginId, (metadata) => {
                const before = readEventSourceFailure(metadata);
                const failure: EventSourceFailure = {
                    reason,
                    count: (before?.count ?? 0) + 1,
                    firstFailedAt: before?.firstFailedAt ?? now,
                    lastFailedAt: now,
                    lastReadAt: before?.lastReadAt ?? lastCompletePull ?? readJustNow,
                    lastPartReadAt: readJustNow ?? before?.lastPartReadAt,
                };
                return { ...metadata, [EVENT_SOURCE_FAILURE_METADATA_KEY]: failure };
            });
        } catch (error) {
            this.logger.warn(
                `Could not store the failed pull of ${pluginId} / user ${userId}: ${textOf(error)}`,
            );
        }
    }

    /** The cursor row is only written after a pull that worked, so it tells when that was. */
    private async lastCompletePull(userId: string, pluginId: string): Promise<string | null> {
        const row = await this.cursorRepository.findByUserAndPlugin(userId, pluginId);
        const lastRead = row?.sweepStartedAt ?? row?.watermark;
        return lastRead?.toISOString() ?? null;
    }

    private async forgetFailure(
        { userId, pluginId, metadata }: UserPluginEntity,
        outcome: PullOutcome,
    ): Promise<void> {
        const failure = readEventSourceFailure(metadata);
        if (!failure) return;
        // A refused position starts the read again, so its first pages work even if it never gets
        // to the end.
        if (failure.reason === 'failed' && outcome !== 'complete') return;
        try {
            await this.userPluginRepository!.changeMetadata(userId, pluginId, (current) => {
                const rest = { ...current };
                delete rest[EVENT_SOURCE_FAILURE_METADATA_KEY];
                return rest;
            });
        } catch (error) {
            this.logger.warn(
                `Could not clear the failed pull of ${pluginId} / user ${userId}: ${textOf(error)}`,
            );
        }
    }

    /** Whatever goes wrong here is the source's failure, the time limit too. */
    private async askSource(
        source: string,
        input: OpenCall['input'],
        ask: () => Promise<EventSourcePullResult>,
        waitForMs: number,
    ): Promise<{ pull: EventSourcePullResult; askedAt: Date }> {
        try {
            const call = this.callFor(source, input, ask);
            const pull = await withinTimeLimit(call.answer, waitForMs);
            this.openCalls.delete(source);
            return { pull, askedAt: call.askedAt };
        } catch (error) {
            if (!(error instanceof SourceTimeLimitError)) this.openCalls.delete(source);
            throw new EventSourceCallError(error);
        }
    }

    /**
     * Keeps the parts that could not be read, each with the time from which it is still to be read. A
     * part is forgotten at the end of the first sweep in which it did not fail.
     */
    private async keepUnreadParts(
        userId: string,
        pluginId: string,
        failedParts: EventSourceFailedPart[],
        isSweepComplete: boolean,
    ): Promise<void> {
        const now = new Date().toISOString();
        for (const { part, error } of failedParts) {
            this.logger.warn(
                `Event-source part "${part}" of ${pluginId} / user ${userId} failed: ${textOf(error)}`,
            );
        }

        await this.userPluginRepository!.changeMetadata(userId, pluginId, (metadata) => {
            const parts = new Map(
                readEventSourceUnreadParts(metadata).map((unread) => [unread.part, unread]),
            );
            for (const { part, name, start, error } of failedParts) {
                const before = parts.get(part);
                const knownName = name ?? before?.name;
                parts.set(part, {
                    part,
                    ...(knownName ? { name: knownName } : {}),
                    reason: eventSourceFailureReason(error),
                    count: (before?.count ?? 0) + 1,
                    firstFailedAt: before?.firstFailedAt ?? now,
                    lastFailedAt: now,
                    start: before?.start ?? { since: start.since, backfill: start.backfill },
                    failedInThisSweep: true,
                });
            }

            let unread = [...parts.values()];
            if (isSweepComplete) {
                unread = unread
                    .filter((entry) => entry.failedInThisSweep)
                    .map((entry) => ({ ...entry, failedInThisSweep: false }));
            }

            const changed = { ...metadata };
            delete changed[EVENT_SOURCE_UNREAD_PARTS_METADATA_KEY];
            if (unread.length > 0) changed[EVENT_SOURCE_UNREAD_PARTS_METADATA_KEY] = unread;
            return changed;
        });
    }

    /**
     * Services let the position of a stopped read expire. One that stays refused is forgotten, and the
     * next pull reads from the last complete read, as it does after a pause of the same length.
     *
     * A first read has no complete read before it. It starts where the stopped one began, not at the
     * epoch: a connector may take that as its whole history. Only the days a person asked for are read
     * again.
     */
    private async dropRefusedPosition(
        row: IngestCursor | null,
        settings: Record<string, unknown>,
        error: unknown,
        metadata: UserPluginEntity['metadata'],
    ): Promise<void> {
        if (!row?.cursor) return;
        if (!(error instanceof EventSourceCallError)) return;
        if (eventSourceFailureReason(error.thrown) !== 'failed') return;
        const failure = readEventSourceFailure(metadata);
        const refusedBefore = failure?.reason === 'failed' ? failure.count : 0;
        if (refusedBefore + 1 < REFUSALS_BEFORE_RESTART) return;

        const readsDaysBack = clampEventSourceBackfillDays(settings.backfillDays) > 0;
        const firstReadFrom = readsDaysBack ? null : row.sweepStartedAt;
        await this.cursorRepository.save({
            userId: row.userId,
            pluginId: row.pluginId,
            cursor: null,
            watermark: row.watermark ?? firstReadFrom,
            sweepStartedAt: row.sweepStartedAt,
        });
    }

    private async pullForUser(
        candidate: RegistryEntryForUse,
        pluginId: string,
        { userId, metadata }: UserPluginEntity,
        pageBudget: number,
        result: PullSourcesResult,
    ): Promise<PullOutcome> {
        const plugin = (await this.materializeForUse(candidate)) as IEventSourcePlugin | null;
        // Its onLoad failed on this first use: skipped, as the eager boot
        // skipped a plugin whose onLoad failed at boot.
        if (!plugin) return 'skipped';
        // Lazy proxies over-report optional methods — tolerate a source
        // that materializes without a real pullEvents (see the lazy-plugin
        // proxy over-reporting gotcha).
        if (typeof plugin.pullEvents !== 'function') return 'skipped';

        const settings = await this.settingsService!.getSettings(pluginId, {
            userId,
            includeSecrets: true,
        });

        const row = await this.cursorRepository.findByUserAndPlugin(userId, pluginId);
        const since = row?.watermark ? row.watermark.toISOString() : EPOCH_ISO;
        let cursor = row?.cursor ?? undefined;
        // Resuming an in-flight sweep keeps its original start; a fresh
        // sweep starts when its first page is asked for — the watermark
        // advances to this on completion.
        let sweepStartedAt = cursor ? row?.sweepStartedAt : null;
        // Only what the connector needs: counts and dates change from tick to tick, and the late
        // answer of an earlier tick is taken over when its input is the same.
        const missedParts = readEventSourceUnreadParts(metadata).map(({ part, start }) => ({
            part,
            start,
        }));
        const failedParts: EventSourceFailedPart[] = [];

        const source = `${pluginId}/${userId}`;
        const startedAt = Date.now();
        for (let page = 0; page < pageBudget; page += 1) {
            const input = {
                since,
                ...(cursor ? { cursor } : {}),
                settings,
                ...(missedParts.length > 0 ? { missedParts } : {}),
            };
            const timeLeft = startedAt + SOURCE_TIME_LIMIT_MS - Date.now();
            let answer: { pull: EventSourcePullResult; askedAt: Date };
            try {
                answer = await this.askSource(
                    source,
                    input,
                    () => plugin.pullEvents(input),
                    timeLeft,
                );
            } catch (error) {
                // The pages before this one are read: the next tick goes on from here.
                if (canGoOnNextTick(error) && page > 0) break;
                if (page === 0) await this.dropRefusedPosition(row, settings, error, metadata);
                throw error;
            }
            const { pull, askedAt } = answer;
            sweepStartedAt ??= askedAt;

            const failedNow = pull.failedParts ?? [];
            const stopping = failedNow.find(({ error }) => {
                return !REASONS_OF_ONE_PART.includes(eventSourceFailureReason(error));
            });
            if (stopping) {
                const error = new EventSourceCallError(stopping.error);
                if (canGoOnNextTick(error) && page > 0) break;
                throw error;
            }
            failedParts.push(...failedNow);
            // A refused part is no page: when the pull fails later, the notice tells a source of which
            // nothing was read from one that was read in part.
            const hasReadSomething = failedNow.length === 0 || pull.events.length > 0;
            if (hasReadSomething) result.pages += 1;

            if (pull.events.length > 0) {
                const ingest = await this.eventIngestService.ingest(userId, pull.events);
                result.inserted += ingest.inserted;
                result.duplicates += ingest.duplicates;
                result.rejected += ingest.rejected;
                result.filtered += ingest.filtered;
            }

            cursor = pull.nextCursor;
            if (!cursor) break;
            if (Date.now() - startedAt >= NEW_PAGES_FOR_MS) break;
        }

        // Before the cursor moves on: what a failed part has missed is known only here.
        if (missedParts.length > 0 || failedParts.length > 0) {
            const isSweepComplete = !cursor;
            await this.keepUnreadParts(userId, pluginId, failedParts, isSweepComplete);
        }

        if (cursor) {
            // Budget or time exhausted mid-sweep — persist the resume point and keep
            // the old watermark so later pages use the same window.
            await this.cursorRepository.save({
                userId,
                pluginId,
                cursor,
                watermark: row?.watermark ?? null,
                sweepStartedAt,
            });
        } else {
            // Sweep complete — advance the watermark to the sweep start.
            await this.cursorRepository.save({
                userId,
                pluginId,
                cursor: null,
                watermark: sweepStartedAt,
                sweepStartedAt: null,
            });
        }
        return cursor ? 'stopped-midway' : 'complete';
    }

    /**
     * Run one out-of-band HISTORICAL backfill for a (plugin, user) pair
     * through the capability's optional `backfill()` method.
     *
     * Deliberately separate from `pullSources()`:
     *   - it is user/caller initiated, not cron-driven;
     *   - it targets an EXPLICIT window instead of the watermark;
     *   - it NEVER touches `ingest_cursors`. Moving the watermark from a
     *     historical sweep would skip everything between the backfill
     *     window and now, so the incremental sweep is left exactly as it
     *     was. Re-delivery across the two is free — the pipeline dedupes
     *     on `(source, sourceEventId)`.
     *
     * Bounded: at most `pageBudget` pages per run and no new page after
     * {@link BACKFILL_NEW_PAGES_FOR_MS}; a window that needs more comes
     * back with `nextCursor` for the caller to resume. A source that stops
     * answering ends the run with `stoppedBy` and keeps what was read. A
     * part of it that cannot be read is named in `unreadParts`, and the run
     * goes on with the next one.
     * `supported: false` (not an error) is the answer for a connector
     * that does not implement the optional method.
     *
     * What lies before the reading position is stored as history, so it
     * starts no trigger and files no Task. The regular sweep may not have
     * read the items since then yet, and drops them as duplicates once they
     * are here, so those are stored as new.
     */
    async backfillSource(
        userId: string,
        pluginId: string,
        options: BackfillSourceOptions,
    ): Promise<BackfillSourceResult> {
        const result: BackfillSourceResult = {
            supported: false,
            pages: 0,
            inserted: 0,
            duplicates: 0,
            rejected: 0,
            filtered: 0,
            complete: false,
            unreadParts: [],
        };

        if (!this.registry || !this.settingsService) {
            this.logger.debug('Plugin system not wired in this runtime — skipping backfill');
            return result;
        }

        const plugin = await this.findBackfillPlugin(userId, pluginId);
        if (typeof plugin === 'string') {
            this.logger.debug(`Backfill skipped: ${pluginId} / user ${userId} is ${plugin}`);
            return result;
        }
        result.supported = true;

        const settings = await this.settingsService.getSettings(pluginId, {
            userId,
            includeSecrets: true,
        });
        const historyBefore = await this.readingPosition(userId, pluginId);

        const pageBudget = options.pageBudget ?? EVENT_SOURCE_BACKFILL_PAGE_BUDGET;
        const source = `${pluginId}/${userId}/backfill`;
        const startedAt = Date.now();
        let cursor = options.cursor;

        for (let page = 0; page < pageBudget; page += 1) {
            const input: EventSourceBackfillInput = {
                since: options.since,
                ...(options.until ? { until: options.until } : {}),
                ...(cursor ? { cursor } : {}),
                settings,
            };
            const timeLeft = startedAt + BACKFILL_TIME_LIMIT_MS - Date.now();
            let sweep: EventSourceBackfillResult;
            try {
                const ask = () => plugin.backfill(input);
                const answer = await this.askSource(source, input, ask, timeLeft);
                sweep = answer.pull;
                this.nameUnreadParts(source, sweep, result.unreadParts);
            } catch (error) {
                if (!(error instanceof EventSourceCallError)) throw error;
                // The pages before this one are here: the next run takes over the late answer.
                if (isTooLate(error) && page > 0) break;
                result.stoppedBy = backfillStopOf(error);
                this.logger.warn(
                    `Backfill stopped for ${pluginId} / user ${userId}: ${textOf(error.thrown)}`,
                );
                break;
            }
            result.pages += 1;

            if (sweep.events.length > 0) {
                const ingest = await this.eventIngestService.ingest(userId, sweep.events, {
                    historyBefore,
                });
                result.inserted += ingest.inserted;
                result.duplicates += ingest.duplicates;
                result.rejected += ingest.rejected;
                result.filtered += ingest.filtered;
            }

            cursor = sweep.nextCursor;
            if (!cursor) {
                // No continuation cursor = the window is drained. A
                // connector that also sets `complete` agrees; one that
                // omits it still means the same thing, since there is
                // nothing left to resume from.
                result.complete = true;
                break;
            }
            if (Date.now() - startedAt >= BACKFILL_NEW_PAGES_FOR_MS) break;
        }

        if (cursor) result.nextCursor = cursor;
        return result;
    }

    /** Throws when the reason concerns the whole source: it would refuse the next parts as well. */
    private nameUnreadParts(
        source: string,
        { failedParts = [] }: EventSourceBackfillResult,
        unreadParts: SourceBackfillUnreadPart[],
    ): void {
        for (const { part, name, error } of failedParts) {
            const reason = eventSourceFailureReason(error);
            if (!REASONS_OF_ONE_PART.includes(reason)) throw new EventSourceCallError(error);

            this.logger.warn(`Part "${part}" of ${source} failed: ${textOf(error)}`);
            const isNamed = unreadParts.some((unread) => unread.part === part);
            if (!isNamed) unreadParts.push({ part, ...(name ? { name } : {}), reason });
        }
    }

    /** Whether `backfillSource()` can read anything for this person, without asking the service. */
    async backfillAbility(userId: string, pluginId: string): Promise<BackfillAbility> {
        const plugin = await this.findBackfillPlugin(userId, pluginId);
        return typeof plugin === 'string' ? plugin : 'supported';
    }

    private async findBackfillPlugin(
        userId: string,
        pluginId: string,
    ): Promise<BackfillPlugin | Exclude<BackfillAbility, 'supported'>> {
        if (!this.registry) return 'not_enabled';
        const registered = this.registry
            .getByCapability(PLUGIN_CAPABILITIES.EVENT_SOURCE)
            .find((reg) => reg.plugin.id === pluginId && reg.state === 'loaded');
        if (!registered) return 'not_enabled';

        const enabled = await this.registry.isPluginEnabledForScope(pluginId, undefined, userId);
        if (!enabled) return 'not_enabled';

        // Materialize FIRST: a cold lazy proxy's synchronous surface is
        // empty, so feature-detecting `backfill` on it would fail-closed
        // for a connector that does implement it.
        const plugin = await this.materializeForUse(registered);
        if (!plugin || !supportsEventSourceBackfill(plugin)) return 'not_supported';
        return plugin;
    }

    /**
     * Everything before it has been read by the regular sweep, or lies before its first one. A part
     * the sweep could not read since is still to be read from its own start. The start of a part that
     * was never read lies days back by choice: for it, new begins when it was first asked for.
     */
    private async readingPosition(userId: string, pluginId: string): Promise<Date> {
        const row = await this.cursorRepository.findByUserAndPlugin(userId, pluginId);
        const position = row?.watermark ?? row?.sweepStartedAt ?? new Date();

        const userPlugin = await this.userPluginRepository?.findByUserAndPlugin(userId, pluginId);
        const missedParts = readEventSourceUnreadParts(userPlugin?.metadata);
        const partStarts = missedParts.map(({ start, firstFailedAt }) =>
            Date.parse(start.backfill ? firstFailedAt : start.since),
        );
        return new Date(Math.min(position.getTime(), ...partStarts));
    }

    /**
     * Materialize a (possibly lazy) plugin before use — a cold proxy's
     * synchronous surface is empty and its method calls come back
     * promise-wrapped (same rationale as `BaseFacadeService`). Waits for its
     * first load to settle; a failing import still rejects (the caller counts
     * it), while an onLoad that failed on this first use — the load resolves,
     * the registry entry turns `error` — answers `null`: the plugin is not run.
     */
    private async materializeForUse(entry: RegistryEntryForUse): Promise<IPlugin | null> {
        const stub = entry.plugin as unknown as { __materialize?: () => Promise<IPlugin> };
        const plugin =
            typeof stub.__materialize === 'function' ? await stub.__materialize() : entry.plugin;
        const failure = pluginLoadFailure(entry, entry.plugin.id);
        if (failure) {
            this.logger.warn(`Event-source plugin skipped: ${failure}`);
            return null;
        }
        return plugin;
    }
}

/** A registry entry as the pull reads it: its plugin, and its state after loading. */
type RegistryEntryForUse = { plugin: IPlugin; state?: string; error?: unknown };
