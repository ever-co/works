import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    NotFoundException,
    Param,
    ParseUUIDPipe,
    Patch,
    Post,
    Query,
    Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
    InboxAnswerUndoService,
    InboxService,
    type InboxReplyOutcome,
    type InboxUndoOutcome,
} from '@ever-works/agent/inbox';
import {
    INBOX_DECISION_PAGE_SIZE,
    type InboxDecisionArchivePreview,
    type InboxDecisionArchiveResult,
    type InboxDecisionCounts,
    type InboxDecisionDto,
    type InboxItemDto,
} from '@ever-works/contracts';
import { CurrentUser } from '../auth/decorators/user.decorator';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import {
    isAiRelayPrincipal,
    isHumanSession,
    requireHumanSession,
    type MachinePrincipalRequest,
} from '../auth/machine-principal';
import { fleetRunOrganizationPin } from '../auth/fleet-run-scope';
import {
    ArchiveInboxDecisionsDto,
    InboxDecisionFiltersQueryDto,
    ListInboxDecisionsQueryDto,
    ListInboxQueryDto,
    ReplyInboxItemDto,
    SetInboxReadStateDto,
} from './dto/inbox.dto';

/**
 * Inbox (operator message center) — API surface.
 *
 *   GET    /api/inbox                 my messages (?status= filter; default = active view;
 *                                     ?taskId= narrows to one Task; ?sourceType= to one
 *                                     producer, e.g. fleet-run) + unread count
 *   GET    /api/inbox/unread-count    badge count (polled by the sidebar)
 *   GET    /api/inbox/decisions       My Decisions — the questions, approvals and escalations
 *                                     waiting on me, ranked blocking-first, with filters
 *   GET    /api/inbox/decisions/counts open + blocking decision counts (header, sidebar)
 *   GET    /api/inbox/decisions/archive-all what "Archive all" would put aside (count + ids)
 *   POST   /api/inbox/decisions/archive-all put aside the confirmed ids (body {ids})
 *   GET    /api/inbox/:id             one message
 *   POST   /api/inbox/:id/reply       answer it — routed per kind (steer/resume run,
 *                                     approve/reject proposal, resolve escalation)
 *   POST   /api/inbox/:id/undo        take my answer back — 10 minutes, while nothing acted on it
 *   PATCH  /api/inbox/:id/read        mark read (body {unread:true} marks unread again)
 *   POST   /api/inbox/:id/archive     archive
 *   POST   /api/inbox/:id/unarchive   restore
 *   DELETE /api/inbox/:id             delete the message (the mirrored records survive)
 *
 * Auth is enforced by the global guard; `@CurrentUser` threads the user
 * id. Every route is owner-scoped inside `InboxService` /
 * `InboxItemRepository`, so a foreign id and a missing id produce the
 * same 404 — no existence oracle. Replying to an already-answered item
 * is a 409.
 */
@ApiTags('inbox')
@Controller('api/inbox')
export class InboxController {
    constructor(
        private readonly inbox: InboxService,
        private readonly undoAnswers: InboxAnswerUndoService,
    ) {}

    @Get()
    @ApiOperation({
        summary:
            'List my inbox — questions, approvals, escalations and notices addressed to me, newest first. `taskId` narrows the list to one Task (the open question a parked fleet run is waiting on).',
    })
    @HttpCode(HttpStatus.OK)
    async list(
        @CurrentUser() auth: AuthenticatedUser,
        @Query() query: ListInboxQueryDto,
        // Appended LAST so positional callers (specs) keep their meaning.
        @Req() req?: MachinePrincipalRequest,
    ): Promise<{
        data: InboxItemDto[];
        meta: { total: number; limit: number; offset: number; unreadCount: number };
    }> {
        const limit = query.limit ?? 50;
        const offset = query.offset ?? 0;
        const { items, total, unreadCount } = await this.inbox.list(auth.userId, {
            status: query.status,
            limit,
            offset,
            // Conditional so the default call shape stays byte-identical
            // for every caller that never sends a Task filter.
            ...(query.taskId ? { taskId: query.taskId } : {}),
            // Self-build slice AU — the "From your fleet" filter; same
            // conditional shape.
            ...(query.sourceType ? { sourceType: query.sourceType } : {}),
            // Works-security (run-token scope) — a fleet-run token reads only
            // the items of its own Organization (`null` = personal scope).
            ...inboxPinOf(req),
        });
        return { data: items, meta: { total, limit, offset, unreadCount } };
    }

    @Get('unread-count')
    @ApiOperation({ summary: 'Unread inbox count — the sidebar badge.' })
    @HttpCode(HttpStatus.OK)
    async unreadCount(
        @CurrentUser() auth: AuthenticatedUser,
        // Appended LAST so positional callers (specs) keep their meaning.
        @Req() req?: MachinePrincipalRequest,
    ): Promise<{ count: number }> {
        const pin = fleetRunOrganizationPin(req);
        return {
            count: pin
                ? await this.inbox.unreadCount(auth.userId, pin)
                : await this.inbox.unreadCount(auth.userId),
        };
    }

    // The decision routes are declared BEFORE `:id`: Nest matches in
    // declaration order, and `:id` would otherwise swallow `decisions` and
    // 400 it through ParseUUIDPipe.

    @Get('decisions')
    @ApiOperation({
        summary:
            'My Decisions — the Inbox items that need me to decide (agent questions, approvals, escalations). The open tab is ranked: work stopped behind it first, then escalation confidence (unscored counts as 0.5), then oldest first. Filter by Agent, Task, Mission, kind, or search.',
    })
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 60, ttl: 60_000 } })
    async listDecisions(
        @CurrentUser() auth: AuthenticatedUser,
        @Query() query: ListInboxDecisionsQueryDto,
    ): Promise<{
        data: InboxDecisionDto[];
        meta: {
            total: number;
            limit: number;
            offset: number;
            openCount: number;
            blockingCount: number;
            lastRaisedAt: string | null;
            /** Pass back as `?cursor=` for the next page; null when nothing ranks after this one. */
            nextCursor: string | null;
        };
    }> {
        const limit = query.limit ?? INBOX_DECISION_PAGE_SIZE;
        const offset = query.offset ?? 0;
        const { items, total, counts, nextCursor } = await this.inbox.listDecisions(auth.userId, {
            status: query.status ?? 'open',
            limit,
            offset,
            ...(query.id ? { id: query.id } : {}),
            ...(query.kind ? { kind: query.kind } : {}),
            ...(query.agentId ? { agentId: query.agentId } : {}),
            ...(query.taskId ? { taskId: query.taskId } : {}),
            ...(query.missionId ? { missionId: query.missionId } : {}),
            ...(query.q?.trim() ? { search: query.q.trim() } : {}),
            ...(query.cursor ? { cursor: query.cursor } : {}),
        });
        return {
            data: items,
            meta: {
                total,
                limit,
                offset,
                openCount: counts.open,
                blockingCount: counts.blocking,
                lastRaisedAt: counts.lastRaisedAt,
                nextCursor: nextCursor ?? null,
            },
        };
    }

    @Get('decisions/counts')
    @ApiOperation({
        summary:
            'My Decisions counts — open decisions, how many have work stopped behind them, and when the latest one was raised.',
    })
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 60, ttl: 60_000 } })
    async decisionCounts(@CurrentUser() auth: AuthenticatedUser): Promise<InboxDecisionCounts> {
        return this.inbox.decisionCounts(auth.userId);
    }

    @Get('decisions/archive-all')
    @ApiOperation({
        summary:
            'What "Archive all" would archive with these filters: how many open decisions match, and the ids of the oldest 200 of them. Reads only.',
    })
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 60, ttl: 60_000 } })
    async previewArchiveAll(
        @CurrentUser() auth: AuthenticatedUser,
        @Query() query: InboxDecisionFiltersQueryDto,
    ): Promise<InboxDecisionArchivePreview> {
        const search = query.q?.trim();
        return this.inbox.previewArchiveAll(auth.userId, {
            ...(query.kind ? { kind: query.kind } : {}),
            ...(query.agentId ? { agentId: query.agentId } : {}),
            ...(query.taskId ? { taskId: query.taskId } : {}),
            ...(query.missionId ? { missionId: query.missionId } : {}),
            ...(search ? { search } : {}),
        });
    }

    @Post('decisions/archive-all')
    @ApiOperation({
        summary:
            'Archive the listed open decisions, at most 200. Nothing is answered, approved or restarted; decisions that are no longer open are left alone and counted as skipped. Each one can be restored.',
    })
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 5, ttl: 60_000 } })
    async archiveAll(
        @CurrentUser() auth: AuthenticatedUser,
        @Body() body: ArchiveInboxDecisionsDto,
    ): Promise<InboxDecisionArchiveResult> {
        // Emptying the queue is the owner's confirmed choice: an agent, a run
        // or an integration must not hide the questions raised about its work.
        requireHumanSession(auth, 'archive all decisions');
        return this.inbox.archiveDecisions(auth.userId, body.ids);
    }

    @Get(':id')
    @ApiOperation({ summary: 'Get one of my inbox messages.' })
    @HttpCode(HttpStatus.OK)
    async getOne(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
        // Appended LAST so positional callers (specs) keep their meaning.
        @Req() req?: MachinePrincipalRequest,
    ): Promise<InboxItemDto> {
        // Works-security (run-token scope) — an item of another Organization
        // is the same 404 as a foreign or missing one for a fleet-run token.
        const pin = fleetRunOrganizationPin(req);
        const item = pin
            ? await this.inbox.getForUser(id, auth.userId, pin)
            : await this.inbox.getForUser(id, auth.userId);
        if (!item) {
            // Foreign and missing are the same answer, on purpose.
            throw new NotFoundException(`Inbox item ${id} not found.`);
        }
        return item;
    }

    @Post(':id/reply')
    @ApiOperation({
        summary:
            'Answer one inbox message. Questions steer/resume the asking run; approvals proxy to approve/reject; escalations resolve with the reply as the note.',
    })
    @HttpCode(HttpStatus.OK)
    // A reply can dispatch a run resume — same throttle posture as the
    // other run-adjacent write endpoints.
    @Throttle({ long: { limit: 30, ttl: 60_000 } })
    async reply(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
        @Body() body: ReplyInboxItemDto,
    ): Promise<InboxReplyOutcome> {
        // Works-security lane 3a — answering an APPROVAL decides the proposal
        // (`decidedVia: 'user'`, which the merge verifier accepts as the human
        // merge approval) and answering an ESCALATION resolves it: both are
        // human gates, so they need a person's interactive session. A
        // question's answer steers the asking run and stays open to a personal
        // API key (the CLI), exactly as before.
        //
        // AI-relay credential (slice a) — but never to an AI relay's token: a question's answer
        // resumes the run that parked it, the same gate `POST /api/tasks/:id/chat` keeps from
        // relays (`answersParkedQuestion`). A relay answers no Inbox message of any kind.
        if (isAiRelayPrincipal(auth)) {
            requireHumanSession(auth, 'answer an Inbox message');
        }
        if (!isHumanSession(auth)) {
            const item = await this.inbox.getForUser(id, auth.userId);
            if (item && (item.kind === 'approval' || item.kind === 'escalation')) {
                requireHumanSession(
                    auth,
                    item.kind === 'approval' ? 'answer an approval' : 'resolve an escalation',
                );
            }
        }
        return this.inbox.reply(auth.userId, id, {
            text: body.text ?? null,
            optionId: body.optionId ?? null,
            // Conditional so a caller that never opts in reaches the
            // service with exactly the call shape it always had.
            ...(body.requireReason === true ? { requireReason: true } : {}),
            ...(body.confirmedChange ? { confirmedChange: body.confirmedChange } : {}),
        });
    }

    @Post(':id/undo')
    @ApiOperation({
        summary:
            'Take back my answer to a question, an approval or an escalation. Possible for 10 minutes, while no run the answer started has begun; otherwise a 409 whose `reason` is `window` or `acted`. The message is open again and keeps the withdrawn answer in `withdrawnAnswers`.',
    })
    @HttpCode(HttpStatus.OK)
    @Throttle({ long: { limit: 30, ttl: 60_000 } })
    async undo(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
    ): Promise<InboxUndoOutcome> {
        // The answer is the owner's word: a run, an agent or an integration
        // must not withdraw it for them.
        requireHumanSession(auth, 'take back an answer');
        return this.undoAnswers.undo(auth.userId, id);
    }

    @Patch(':id/read')
    @ApiOperation({ summary: 'Mark one message read (body {unread:true} flips it back).' })
    @HttpCode(HttpStatus.OK)
    async setReadState(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
        @Body() body: SetInboxReadStateDto,
    ): Promise<InboxItemDto> {
        return this.inbox.setUnread(id, auth.userId, body.unread === true);
    }

    @Post(':id/archive')
    @ApiOperation({ summary: 'Archive one message.' })
    @HttpCode(HttpStatus.OK)
    async archive(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
    ): Promise<InboxItemDto> {
        return this.inbox.setArchived(id, auth.userId, true);
    }

    @Post(':id/unarchive')
    @ApiOperation({ summary: 'Restore one archived message.' })
    @HttpCode(HttpStatus.OK)
    async unarchive(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
    ): Promise<InboxItemDto> {
        return this.inbox.setArchived(id, auth.userId, false);
    }

    @Delete(':id')
    @ApiOperation({
        summary:
            'Delete one message. The mirrored records (escalation / proposal / run) are untouched.',
    })
    @HttpCode(HttpStatus.OK)
    async remove(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', ParseUUIDPipe) id: string,
    ): Promise<{ deleted: true; itemId: string }> {
        await this.inbox.delete(id, auth.userId);
        return { deleted: true, itemId: id };
    }
}

/**
 * Works-security (run-token scope) — the Inbox list's Organization filter for
 * a fleet-run token, spread into the list options; `{}` for every other
 * credential so their call shape stays exactly what it was.
 */
function inboxPinOf(req: MachinePrincipalRequest | undefined): { organizationId?: string | null } {
    const pin = fleetRunOrganizationPin(req);
    return pin ? { organizationId: pin.organizationId } : {};
}
