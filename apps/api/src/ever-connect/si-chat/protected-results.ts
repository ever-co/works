import type { DataSource } from 'typeorm';
import { DISPLAY_ONLY_CONTEXT } from '@ever-works/contracts';
import type { PluginSecretEncService } from '@ever-works/agent/plugins';
import {
    type ChatAuthority,
    type ChatMember,
    type ChatMessage,
    type ProtectedAnswer,
    type Removal,
    authority,
    denied,
    identifier,
    project,
    removalNotice,
    removalReason,
    validMessage,
} from './result-policy';

const TABLE = 'ever_si_chat_results';
function validTimestamp(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function stamp(value: number) {
    if (!validTimestamp(value)) throw denied();
    return String(value).padStart(16, '0');
}
const purpose = 'ever-si-chat-answer-v1';
const fields = [
    'tenant_id',
    'organization_id',
    'user_id',
    'conversation_id',
    'message_id',
] as const;
type Coordinates = Record<(typeof fields)[number], string>;
type Anchor = Record<`parent_${keyof Coordinates}`, string> & {
    marker: string;
    message_tenant_id: string;
    message_organization_id: string;
};
type Organization = Pick<ChatMember, 'tenantId' | 'organizationId'> & { userId?: string };
type SweepMode = 'changed' | 'due';
const pageSize = 50;
const maxPages = 2;

/** Private scheduler checkpoint. Never accept this from a request or event payload. */
export type SweepCursor = Organization & { mode: SweepMode; after: string };
export interface CatchUpCursor {
    mode: 'all-due';
    cutoff: number;
    after: string;
}
export interface SweepResult<Cursor = SweepCursor> {
    checked: number;
    removed: number;
    pending: number;
    next?: Cursor;
}

export class ProtectedResultStorageError extends Error {
    constructor() {
        super('Protected answer storage unavailable');
        this.name = 'ProtectedResultStorageError';
    }
}

// Expected duplicate or missing-parent conflicts are denials. Other write failures
// need a distinct operational signal, with no bound query arguments or driver details.
function insertFailure(error: unknown): never {
    const code = (error as { code?: unknown })?.code;
    if (
        typeof code === 'string' &&
        [
            '23505',
            '23503',
            'SQLITE_CONSTRAINT_PRIMARYKEY',
            'SQLITE_CONSTRAINT_UNIQUE',
            'SQLITE_CONSTRAINT_FOREIGNKEY',
            'ER_DUP_ENTRY',
            'ER_NO_REFERENCED_ROW_2',
        ].includes(code)
    )
        throw denied();
    throw new ProtectedResultStorageError();
}

type Row = Coordinates & {
    created: string;
    due: string | null;
    lineage: string | null;
    payload: string | null;
    notice: string | null;
};
type SweepRow = Coordinates & Pick<Row, 'due' | 'lineage' | 'notice'>;
type Secrets = Pick<PluginSecretEncService, 'isEnabled' | 'encryptValue' | 'decryptValue'>;
/** Only sweeps pass a signal. Cancel the lookup on abort. The per-row deadline is
 * one quarter of the removal window divided by 100 (750 ms to 9 s). */
export type CurrentAuthority = (
    ...request: [member: ChatMember, signal?: AbortSignal]
) => Promise<((typeof request)[0] & ChatAuthority) | null>;

const incompleteNotice =
    '(r.notice IS NOT NULL AND (r.payload IS NOT NULL OR r.lineage IS NOT NULL OR r.due IS NOT NULL))';

function retirement(row: Row): Removal | undefined {
    if (row.notice === null) return undefined;
    if (row.payload !== null || row.lineage !== null || row.due !== null) throw denied();
    return removalNotice(row.notice);
}

function coordinates(ref: ChatMessage): Coordinates {
    if (!validMessage(ref)) throw denied();
    return {
        tenant_id: ref.tenantId,
        organization_id: ref.organizationId,
        user_id: ref.userId,
        conversation_id: ref.conversationId,
        message_id: ref.messageId,
    };
}
function reference(row: Coordinates): ChatMessage {
    return {
        tenantId: row.tenant_id,
        organizationId: row.organization_id,
        userId: row.user_id,
        conversationId: row.conversation_id,
        messageId: row.message_id,
    };
}

function matchesAnchor(keys: Coordinates, row?: Anchor) {
    return (
        row?.marker === DISPLAY_ONLY_CONTEXT &&
        row.message_tenant_id === keys.tenant_id &&
        row.message_organization_id === keys.organization_id &&
        fields.every((key) => row[`parent_${key}`] === keys[key])
    );
}

/** Stored policy is a canonical projection. Missing, malformed or empty provenance cannot
 * justify keeping an answer. Do not treat an unavailable live authority as corrupted data. */
function storedAuthority(ref: ChatMessage, lineage: string | null) {
    if (!lineage) return;
    try {
        const used = authority(ref, JSON.parse(lineage));
        if (Object.keys(used.grants).length && JSON.stringify(used) === lineage) return used;
    } catch {
        // Do not surface the original JSON or parser diagnostic.
        return;
    }
}

function targetScope({ tenantId, organizationId, userId }: Organization) {
    if (
        !identifier(tenantId) ||
        !identifier(organizationId) ||
        (userId !== undefined && !identifier(userId))
    )
        throw denied();
    return { tenantId, organizationId, userId };
}

function resume(scope: Organization, mode: SweepMode, next?: SweepCursor) {
    if (next === undefined) return;
    if (
        !next ||
        next.mode !== mode ||
        next.tenantId !== scope.tenantId ||
        next.organizationId !== scope.organizationId ||
        next.userId !== scope.userId ||
        !identifier(next.after)
    )
        throw denied();
    return next.after;
}

function resumeAll(value: unknown, now: number) {
    if (!validTimestamp(now)) throw denied();
    if (value === undefined) return { cutoff: now, after: undefined };
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw denied();
    const { mode, cutoff, after } = value as Partial<CatchUpCursor>;
    if (mode !== 'all-due' || !identifier(after) || !validTimestamp(cutoff) || cutoff > now)
        throw denied();
    return { cutoff, after };
}

function sameScope(row: Coordinates, scope: Organization) {
    return (
        row.tenant_id === scope.tenantId &&
        row.organization_id === scope.organizationId &&
        (scope.userId === undefined || row.user_id === scope.userId)
    );
}

function content(secrets: Secrets, value: string) {
    if (!secrets.isEnabled() || !value.startsWith('enc::v1::') || Buffer.byteLength(value) > 64000)
        throw denied();
    return value;
}

/** Never register a timer or open storage on import. The host supplies current, server-side rights.
 * A null authority means verified withdrawal. Unreachable or inconclusive authorities must throw. */
export class ProtectedResults {
    private constructor(
        private readonly db: DataSource,
        private readonly secrets: Secrets,
        private readonly resolve: CurrentAuthority,
        private readonly clock: () => number,
        private readonly checkMs: number,
    ) {}

    static create(
        db: DataSource,
        secrets: Secrets,
        resolve: CurrentAuthority,
        env: Pick<NodeJS.ProcessEnv, string> = process.env,
        clock: () => number = Date.now,
    ) {
        if (env.EVER_WORKS_SI_CHAT_ENABLED !== 'true') return;
        const raw = env.EVER_WORKS_SI_CHAT_REMOVAL_MAX_MIN ?? '60';
        if (!/^[1-9][0-9]?$/.test(raw) || +raw < 5 || +raw > 60) return;
        return new ProtectedResults(db, secrets, resolve, clock, Math.floor((+raw * 60000) / 2));
    }

    private async current(ref: ChatMessage, signal?: AbortSignal) {
        const { tenantId, organizationId, userId } = ref;
        const member = { tenantId, organizationId, userId };
        const value = signal ? await this.resolve(member, signal) : await this.resolve(member);
        return value === null ? null : authority(ref, value);
    }

    private async sweepAuthority(ref: ChatMessage) {
        // Reserve half the check interval for paging and writes, even when
        // every lookup on both pages stalls. Only race the read, never a
        // retirement or renewal that might still commit after this returns.
        const ms = Math.floor(this.checkMs / (2 * maxPages * pageSize));
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const expired = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
                reject(denied());
                controller.abort();
            }, ms);
        });
        try {
            return await Promise.race([this.current(ref, controller.signal), expired]);
        } finally {
            clearTimeout(timer);
        }
    }

    /** A positive snapshot can already be as old as the lookup. Keep its
     * original deadline across writes. Always process a confirmed withdrawal
     * before checking the clock, even when the response arrives late. */
    private positiveDeadline() {
        let previous = this.clock();
        const deadline = previous + this.checkMs;
        return () => {
            const now = this.clock();
            if (
                !Number.isSafeInteger(previous) ||
                previous < 0 ||
                !Number.isSafeInteger(now) ||
                now < previous ||
                now >= deadline
            )
                throw denied();
            previous = now;
            return { now, due: stamp(deadline) };
        };
    }

    /** The ordinary row must be an empty protected placeholder in this member's private thread. */
    private anchorQuery(ref: ChatMessage) {
        const column = (name: string) => this.db.driver.escape(name);
        const query = this.db
            .createQueryBuilder()
            .select('m.id', 'parent_message_id')
            .addSelect('c.id', 'parent_conversation_id')
            .addSelect('c.' + column('tenantId'), 'parent_tenant_id')
            .addSelect('c.' + column('organizationId'), 'parent_organization_id')
            .addSelect('c.' + column('userId'), 'parent_user_id')
            .addSelect('m.' + column('tenantId'), 'message_tenant_id')
            .addSelect('m.' + column('organizationId'), 'message_organization_id')
            .addSelect('m.content', 'marker')
            .from('conversation_messages', 'm')
            .innerJoin('conversations', 'c', 'c.id = m.' + column('conversationId'))
            .where('m.id = :messageId AND c.id = :conversationId')
            .andWhere('c.' + column('tenantId') + ' = :tenantId')
            .andWhere('c.' + column('organizationId') + ' = :organizationId')
            .andWhere('c.' + column('userId') + ' = :userId')
            .andWhere('m.' + column('tenantId') + ' = :tenantId')
            .andWhere('m.' + column('organizationId') + ' = :organizationId')
            .andWhere('m.' + column('replyToMessageId') + ' IS NULL')
            .andWhere("m.role = 'assistant' AND m.parts IS NULL AND c.kind = 'direct'")
            .andWhere("m.status = 'sent' AND m.mentions IS NULL AND m.attachments IS NULL")
            .andWhere(
                'm.' +
                    column('authorType') +
                    " = 'system' AND m." +
                    column('authorId') +
                    ' IS NULL',
            )
            .andWhere('c.' + column('agentId') + ' IS NULL')
            .andWhere(
                'c.' + column('contextType') + ' IS NULL AND c.' + column('contextId') + ' IS NULL',
            )
            // An unaddressed thread has no participants, or only its active owner. Agent IDs
            // on a conversation can become null independently when the agent is deleted.
            .andWhere(
                `NOT EXISTS (SELECT 1 FROM conversation_participants p
                WHERE p.${column('conversationId')} = c.id
                AND (p.${column('participantType')} <> 'user'
                    OR p.${column('participantId')} <> :owner
                    OR p.${column('leftAt')} IS NOT NULL))`,
            );
        return query.setParameters({ ...ref, owner: ref.userId });
    }

    private async anchored(ref: ChatMessage) {
        return matchesAnchor(coordinates(ref), await this.anchorQuery(ref).getRawOne<Anchor>());
    }

    /** Read the private parent and protected row in one statement, including
     * notices. Only message_id shares its parent's SQL type on every driver. */
    private async attached(ref: ChatMessage): Promise<Row> {
        const keys = coordinates(ref);
        const row = await this.anchorQuery(ref)
            .innerJoin(TABLE, 'r', 'r.message_id = m.id')
            .addSelect('r.*')
            .andWhere('r.tenant_id = :tenant_id AND r.organization_id = :organization_id', keys)
            .andWhere('r.user_id = :user_id AND r.conversation_id = :conversation_id')
            .getRawOne<Anchor & Row>();
        if (!row || !matchesAnchor(keys, row) || !fields.every((key) => row[key] === keys[key]))
            throw denied();
        return row;
    }

    private async find(ref: ChatMessage) {
        const keys = coordinates(ref);
        const row = await this.db
            .createQueryBuilder()
            .select('r.*')
            .from(TABLE, 'r')
            .where(keys)
            .getRawOne<Row>();
        if (!row || !fields.every((key) => row[key] === keys[key])) throw denied();
        return row;
    }

    /** Capture authority before requesting an answer. The caller cannot supply grant epochs. */
    async begin(message: ChatMessage) {
        const keys = coordinates(message);
        const ref = reference(keys);
        if (!this.secrets.isEnabled() || !(await this.anchored(ref))) throw denied();
        const initial = this.positiveDeadline();
        const allowed = await this.current(ref);
        if (!allowed) throw denied();
        initial();
        return async (input: ProtectedAnswer) => {
            const { answer, used } = project(allowed, input);
            const lineage = JSON.stringify(used);
            const created = stamp(this.clock());
            const plaintext = JSON.stringify({ purpose, keys, lineage, created, answer });
            if (Buffer.byteLength(plaintext) > 46000 || !this.secrets.isEnabled()) throw denied();
            const payload = content(this.secrets, this.secrets.encryptValue(plaintext));
            const checked = this.positiveDeadline();
            if (!(await this.anchored(ref)) || removalReason(used, await this.current(ref)))
                throw denied();
            // The message key is consumed even after removal. Never upsert a retired value.
            await this.db
                .createQueryBuilder()
                .insert()
                .into(TABLE)
                .values({
                    ...keys,
                    created,
                    lineage,
                    payload,
                    notice: null,
                    due: checked().due,
                })
                .execute()
                .catch(insertFailure);
            const row = await this.find(ref);
            if (row.notice !== null || 'reason' in (await this.review(row))) throw denied();
            checked();
        };
    }

    /** A competing retirement must clear all three fields. For an active row
     * return only its schedule, never the answer or its lineage. */
    private async competing(row: Coordinates) {
        const keys = coordinates(reference(row));
        const saved = await this.db
            .createQueryBuilder()
            .select([...fields, 'notice', 'due'].map((field) => 'r.' + field))
            .from(TABLE, 'r')
            .where(keys)
            .andWhere('NOT ' + incompleteNotice)
            .andWhere('(r.notice IS NOT NULL OR r.due IS NOT NULL)')
            .getRawOne<Coordinates & Pick<Row, 'notice' | 'due'>>();
        if (!saved || !fields.every((key) => saved[key] === keys[key])) throw denied();
        const notice = saved.notice === null ? undefined : removalNotice(saved.notice);
        return { notice, due: saved.due };
    }

    private async remove(row: Coordinates, reason: Removal) {
        const result = await this.db
            .createQueryBuilder()
            .update(TABLE)
            .set({ payload: null, lineage: null, due: null, notice: reason })
            .where(coordinates(reference(row)))
            .andWhere('notice IS NULL')
            .execute();
        if (result.affected !== 1) {
            const { notice } = await this.competing(row);
            if (notice === undefined) throw denied();
            // A concurrent sweep already won. Readers still see the fixed notice, but
            // only the transaction that cleared the bundle reports a removal.
            return { reason: notice, changed: false };
        }
        return { reason, changed: true };
    }

    private async review(row: SweepRow, sweeping = false) {
        const ref = reference(row);
        const used = storedAuthority(ref, row.lineage);
        if (!used) return this.remove(row, 'access');
        let live: ChatAuthority | null;
        try {
            live = sweeping ? await this.sweepAuthority(ref) : await this.current(ref);
        } catch {
            // Deleting an organization clears the parent scope columns. This independent
            // proof of detachment survives even when the former authority cannot respond.
            if (!(await this.anchored(ref))) return this.remove(row, 'access');
            throw denied();
        }
        const reason = removalReason(used, live);
        if (!(await this.anchored(ref))) return this.remove(row, 'access');
        if (reason) return this.remove(row, reason);
        return { used };
    }

    private open(payload: string) {
        try {
            return JSON.parse(this.secrets.decryptValue(content(this.secrets, payload)));
        } catch {
            // Neither the encrypted envelope nor malformed plaintext belongs in an error.
            throw denied();
        }
    }

    /** May retire a stale answer. A returned view is for immediate display only. */
    async read(message: ChatMessage) {
        const ref = reference(coordinates(message));
        const row = await this.attached(ref);
        const removed = (reason: Removal) => ({ handling: DISPLAY_ONLY_CONTEXT, removed: reason });
        const prior = retirement(row);
        if (prior !== undefined) return removed(prior);
        const checked = this.positiveDeadline();
        const review = await this.review(row);
        const live = await this.attached(ref);
        const notice = retirement(live);
        if (notice !== undefined) return removed(notice);
        if ('reason' in review || live.lineage !== row.lineage || live.created !== row.created)
            throw denied();
        checked();
        return this.reveal(live, review.used);
    }

    private reveal(live: Row, used: ChatAuthority) {
        if (!live.payload) throw denied();
        const body = this.open(live.payload);
        if (
            body.purpose !== purpose ||
            body.lineage !== live.lineage ||
            body.created !== live.created ||
            !fields.every((key) => body.keys[key] === live[key])
        )
            throw denied();
        return {
            handling: DISPLAY_ONLY_CONTEXT,
            ...project(used, body.answer).answer,
        };
    }

    private page(scope: Organization | null, cutoff?: string, cursor?: string) {
        // An active row without a deadline needs an immediate authority check.
        const active = cutoff
            ? '(r.notice IS NULL AND (r.due IS NULL OR r.due <= :cutoff))'
            : 'r.notice IS NULL';
        const query = this.db
            .createQueryBuilder()
            // The recheck never needs the encrypted result body.
            .select([...fields, 'lineage', 'due', 'notice'].map((field) => 'r.' + field))
            .from(TABLE, 'r')
            .where('(' + active + ' OR ' + incompleteNotice + ')', { cutoff });
        if (scope) {
            const { tenantId, organizationId, userId } = scope;
            query.andWhere('r.tenant_id = :tenantId AND r.organization_id = :organizationId', {
                tenantId,
                organizationId,
            });
            if (userId) query.andWhere('r.user_id = :userId', { userId });
        } else if (!cutoff) throw denied();
        if (cursor) query.andWhere('r.message_id > :cursor', { cursor });
        return query
            .orderBy('message_id', 'ASC')
            .limit(pageSize + 1)
            .getRawMany<SweepRow>();
    }

    private async recheck(row: SweepRow) {
        // A selected notice still has residual state. Report it as pending
        // without contacting the authority or rewriting an uncertain row.
        if (row.notice !== null) throw denied();
        const checked = this.positiveDeadline();
        const reviewed = await this.review(row, true);
        if ('reason' in reviewed) return reviewed.changed;
        const update = await this.db
            .createQueryBuilder()
            .update(TABLE)
            .set({ due: checked().due })
            .where(coordinates(reference(row)))
            .andWhere('notice IS NULL')
            .andWhere(row.due === null ? 'due IS NULL' : 'due = :due', { due: row.due })
            .execute();
        if (update.affected !== 1) {
            const saved = await this.competing(row);
            if (saved.notice === undefined) {
                // Check both the original review and the winning schedule at the
                // time of the reread, not at the scan's possibly older cutoff.
                const { now } = checked();
                const due = Number(saved.due);
                if (stamp(due) !== saved.due || due <= now || due - now > this.checkMs)
                    throw denied();
            }
        }
        return false;
    }

    /** At most two pages per call. Continue only from the same host's durable job state. */
    async sweep(scope: Organization, mode: SweepMode, next?: SweepCursor): Promise<SweepResult> {
        const target = targetScope(scope);
        const start = resume(target, mode, next);
        const cutoff = mode === 'due' ? stamp(this.clock()) : undefined;
        const { counts, after } = await this.scan(target, cutoff, start);
        return after ? { ...counts, next: { ...target, mode, after } } : counts;
    }

    /** Server scheduler only. Scan retained messages even when their organization no longer exists. */
    async catchUpAll(next?: CatchUpCursor): Promise<SweepResult<CatchUpCursor>> {
        // Keep one cutoff across restarts. Rows becoming due during a pass belong to the next pass.
        const { cutoff, after: start } = resumeAll(next, this.clock());
        const { counts, after } = await this.scan(null, stamp(cutoff), start);
        return after ? { ...counts, next: { mode: 'all-due', cutoff, after } } : counts;
    }

    private async scan(target: Organization | null, cutoff?: string, start?: string) {
        let after = start;
        const counts = { checked: 0, removed: 0, pending: 0 };
        for (let page = 0; page < maxPages; page++) {
            const rows = await this.page(target, cutoff, after);
            for (const row of rows.slice(0, pageSize)) {
                if (target && !sameScope(row, target)) continue;
                counts.checked++;
                try {
                    if (await this.recheck(row)) counts.removed++;
                } catch {
                    counts.pending++;
                }
            }
            if (rows.length <= pageSize) return { counts };
            // The query resumes strictly after this key. Advancing past the lookahead
            // row itself would skip the first unchecked message on the following page.
            after = rows[pageSize - 1].message_id;
        }
        if (!after) throw denied();
        return { counts, after };
    }
}
