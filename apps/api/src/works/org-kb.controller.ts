import {
    BadRequestException,
    Body,
    Controller,
    Delete,
    ForbiddenException,
    Get,
    Headers,
    HttpCode,
    HttpStatus,
    NotFoundException,
    Param,
    ParseUUIDPipe,
    Patch,
    Post,
    Query,
    Req,
    UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { KnowledgeBaseService, WorkOwnershipService } from '@ever-works/agent/services';
import {
    CreateKbDocumentDto,
    KbDocumentQueryDto,
    UpdateKbDocumentDto,
    UpdateKbInheritanceDto,
} from '@ever-works/agent/dto';
import { KB_BASE_CONTENT_HASH_HEADER } from '@ever-works/contracts';
import { OrganizationMembershipService } from '../organizations/organization-membership.service';
import {
    OrganizationOwnershipGuard,
    OrgAdmin,
} from '../organizations/guards/organization-ownership.guard';
import type { KbDocumentClass, KbDocumentStatus, KbReviewState } from '@ever-works/agent/entities';
import { AuthSessionGuard, CurrentUser } from '../auth';
import {
    isHumanSession,
    refuseMachinePrincipalAction,
    type MachinePrincipalRequest,
} from '../auth/machine-principal';
import { AuthenticatedUser } from '@src/auth/types/auth.types';
import {
    changesKbContent,
    kbNonSessionWritesProposed,
    parseKbBaseContentHash,
} from './kb-write-review';

/** As for the documents of a Work (`KbDocumentQueryDto.q`). */
const SEARCH_MAX_LENGTH = 200;

function inheritedSearchWords(q?: string): string {
    if (q === undefined) return '';
    const readable = typeof q === 'string' && q.length <= SEARCH_MAX_LENGTH;
    if (!readable) {
        throw new BadRequestException(
            `q must be a text of at most ${SEARCH_MAX_LENGTH} characters`,
        );
    }
    return q.trim();
}

/**
 * Organization-level KB administration.
 *
 * Routes only accept the inheritable classes (`legal`, `style`, `seo`)
 * per spec D2; the service-layer guard enforces that — controller
 * doesn't need a separate class filter.
 *
 * Permission gate: org-scoped routes require the caller to belong to
 * the Tenant that owns the target Organization. The tenant-ownership
 * check is delegated to the shared `OrganizationMembershipService`
 * (`ensureMember` / `ensureAdmin`) so every raw
 * `/api/organizations/:orgId/...` route platform-wide reuses ONE
 * audited implementation instead of re-deriving the comparison.
 * A future PR will tighten the write path to a true org-admin role
 * once that role concept (a schema + product decision) lands; the
 * `ensureAdmin` seam is already in place for it.
 */
@ApiTags('Knowledge Base (Organization)')
@ApiBearerAuth('JWT-auth')
@Controller('api')
@UseGuards(AuthSessionGuard)
export class OrgKbController {
    constructor(
        private readonly kb: KnowledgeBaseService,
        // Security: these legacy un-prefixed `/api/organizations/:orgId/...`
        // routes are NOT scope-prefixed, so ScopeResolverMiddleware yields
        // EMPTY_SCOPE and ScopeOwnershipGuard passes trivially — i.e. the
        // global scope guards do NOT authorize the attacker-supplied
        // `:orgId`/`?orgId`. We resolve org→tenant and caller→tenant via
        // the shared membership service (mirrors OrganizationService.update
        // / upgradeFromAccount).
        private readonly membership: OrganizationMembershipService,
        private readonly ownershipService: WorkOwnershipService,
    ) {}

    /**
     * Security: the inheritable Work routes accept an attacker-controlled
     * `?orgId` query param that selects the org-scope to read from. Trust
     * the Work, not the param: gate on view-access to the Work and resolve
     * the org from the Work's real `organizationId`. Returns the org scope
     * to actually query — `null` when the Work has no org (no inheritable
     * org docs) — and rejects a supplied `orgId` that doesn't match the
     * Work's org, preventing cross-tenant KB reads via a foreign orgId.
     */
    private async resolveWorkOrgScope(
        workId: string,
        userId: string,
        suppliedOrgId: string | null | undefined,
    ): Promise<string | null> {
        const { work } = await this.ownershipService.ensureCanView(workId, userId);
        const workOrgId = work.organizationId ?? null;
        if (suppliedOrgId && suppliedOrgId !== workOrgId) {
            throw new ForbiddenException(
                'orgId does not match the organization of the requested Work',
            );
        }
        return workOrgId;
    }

    @Get('organizations/:orgId/kb/documents')
    @UseGuards(OrganizationOwnershipGuard)
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'List organization-level KB documents' })
    @ApiQuery({ name: 'class', required: false, description: 'Filter by class (legal|style|seo)' })
    @ApiResponse({ status: 200, description: 'List of org KB documents' })
    async listOrgDocuments(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('orgId') orgId: string,
        @Query() query: KbDocumentQueryDto,
    ) {
        // Security: reject cross-tenant reads of another org's KB docs.
        // `OrganizationOwnershipGuard` (above) already enforces this
        // default-on; the inline call is retained as defense-in-depth.
        await this.membership.ensureMember(orgId, auth.userId);
        return this.kb.listOrgDocuments(orgId, {
            class: query.class as KbDocumentClass | undefined,
        });
    }

    @Post('organizations/:orgId/kb/documents')
    @UseGuards(OrganizationOwnershipGuard)
    @OrgAdmin()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({
        summary: 'Create an organization-level KB document',
        description:
            'Restricted to inheritable classes (legal / style / seo). All Works in the org with kbConfig.inheritance.<class> != "disabled" inherit this document at the same path unless they have their own override.',
    })
    @ApiResponse({ status: 201, description: 'Org KB document created' })
    @ApiResponse({ status: 400, description: 'Class not in inheritable set' })
    async createOrgDocument(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('orgId') orgId: string,
        @Body() body: CreateKbDocumentDto,
    ) {
        // Security: reject cross-tenant writes (stored prompt-injection /
        // repo poisoning of another tenant's org via attacker-supplied orgId).
        // `@OrgAdmin()` + `OrganizationOwnershipGuard` (above) enforce this
        // default-on via the write-side `ensureAdmin` seam — today the same
        // tenant-ownership check as `ensureMember` (org-admin role re-deferred).
        // The inline call is retained as defense-in-depth.
        await this.membership.ensureAdmin(orgId, auth.userId);
        return this.kb.createOrgDocument(orgId, auth.userId, {
            path: body.path,
            title: body.title,
            class: body.class as KbDocumentClass,
            body: body.body,
            description: body.description ?? null,
            tags: body.tags,
            categories: body.categories,
            language: body.language,
            status: body.status as KbDocumentStatus | undefined,
        });
    }

    @Get('organizations/:orgId/kb/documents/*idOrPath')
    @UseGuards(OrganizationOwnershipGuard)
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Read one organization-level KB document',
        description: 'By its id or by its path (e.g. `legal/privacy.md`), whatever its status.',
    })
    @ApiResponse({ status: 200, description: 'Org KB document with its text' })
    @ApiResponse({ status: 404, description: 'No such document in this organization' })
    async getOrgDocument(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('orgId') orgId: string,
        // Express 5 hands a catch-all segment over as an array.
        @Param('idOrPath') idOrPath: string | string[],
    ) {
        await this.membership.ensureMember(orgId, auth.userId);
        const joinedIdOrPath = Array.isArray(idOrPath) ? idOrPath.join('/') : idOrPath;
        const document = await this.kb.getOrgDocument(orgId, joinedIdOrPath);
        if (!document) throw this.documentNotFound(joinedIdOrPath);
        return document;
    }

    @Patch('organizations/:orgId/kb/documents/:docId')
    @UseGuards(OrganizationOwnershipGuard)
    @OrgAdmin()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Update an organization-level KB document',
        description:
            'Every Work that inherits the document reads the new version. `status: archived` takes it away from all of them, another status brings an archived document back. A Work that has its own version keeps it.',
    })
    @ApiResponse({ status: 200, description: 'Org KB document updated' })
    @ApiResponse({ status: 403, description: 'The document is locked' })
    @ApiResponse({ status: 404, description: 'No such document in this organization' })
    @ApiResponse({ status: 409, description: 'The text changed since the edit began' })
    async updateOrgDocument(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('orgId') orgId: string,
        @Param('docId', new ParseUUIDPipe()) docId: string,
        @Body() body: UpdateKbDocumentDto,
        @Req() req?: MachinePrincipalRequest,
        /** The body fingerprint the edit was made on, as on `PATCH works/:id/kb/documents/:docId`. */
        @Headers(KB_BASE_CONTENT_HASH_HEADER) baseContentHashHeader?: string,
    ) {
        await this.membership.ensureAdmin(orgId, auth.userId);
        refuseMachinePrincipalAction(
            auth,
            req,
            'edit an organization document',
            'every Work of the organization reads it; a person edits it in the app.',
        );
        const baseContentHash = parseKbBaseContentHash(baseContentHashHeader);
        const { reviewState: requestedReviewState, ...patch } = body;
        const isUnattendedEdit =
            changesKbContent(patch) && !isHumanSession(auth) && kbNonSessionWritesProposed();
        const reenterReview = requestedReviewState === 'proposed' || isUnattendedEdit;
        const document = await this.kb.editOrgDocument(
            orgId,
            docId,
            auth.userId,
            {
                ...patch,
                status: patch.status as KbDocumentStatus | undefined,
                class: patch.class as KbDocumentClass | undefined,
                ...(reenterReview ? { reviewState: 'proposed' as KbReviewState } : {}),
            },
            { baseContentHash },
        );
        if (!document) throw this.documentNotFound(docId);
        return document;
    }

    @Delete('organizations/:orgId/kb/documents/:docId')
    @UseGuards(OrganizationOwnershipGuard)
    @OrgAdmin()
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({
        summary: 'Delete an organization-level KB document',
        description:
            'For good. No Work inherits it any more; a Work that has its own version keeps it. To take a document away and be able to bring it back, archive it (`PATCH` with `status: archived`).',
    })
    @ApiResponse({ status: 204, description: 'Org KB document deleted' })
    @ApiResponse({ status: 403, description: 'The document is locked' })
    @ApiResponse({ status: 404, description: 'No such document in this organization' })
    async deleteOrgDocument(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('orgId') orgId: string,
        @Param('docId', new ParseUUIDPipe()) docId: string,
        @Req() req?: MachinePrincipalRequest,
    ): Promise<void> {
        await this.membership.ensureAdmin(orgId, auth.userId);
        refuseMachinePrincipalAction(
            auth,
            req,
            'delete an organization document',
            'every Work of the organization reads it; a person deletes it in the app.',
        );
        const deleted = await this.kb.deleteOrgDocument(orgId, docId, auth.userId);
        if (!deleted) throw this.documentNotFound(docId);
    }

    /** The same answer for a missing document and for one of another organization. */
    private documentNotFound(idOrPath: string): NotFoundException {
        return new NotFoundException(`KB document not found: ${idOrPath}`);
    }

    @Get('works/:id/kb/inheritance')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Which documents of the organization a Work uses',
        description:
            'One mode per class (legal / style / seo): `inherit` uses the documents of the organization next to those of the Work, `override` only those of the Work, `disabled` puts no document of the class into a prompt. `companyDocuments` counts what the organization has published; it is null for a Work without an organization.',
    })
    @ApiResponse({ status: 200, description: 'The mode of each class' })
    async getInheritance(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', new ParseUUIDPipe()) workId: string,
    ) {
        return this.kb.getInheritanceSettings(workId, auth.userId);
    }

    @Patch('works/:id/kb/inheritance')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Choose which documents of the organization a Work uses',
        description: 'For people who may edit the Work. A class that is left out keeps its mode.',
    })
    @ApiResponse({ status: 200, description: 'The mode of each class after the change' })
    @ApiResponse({ status: 400, description: 'Not one of the three modes' })
    @ApiResponse({ status: 403, description: 'The Work is read-only for the caller' })
    @ApiResponse({ status: 409, description: 'The Work has no organization' })
    async updateInheritance(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', new ParseUUIDPipe()) workId: string,
        @Body() body: UpdateKbInheritanceDto,
        @Req() req?: MachinePrincipalRequest,
    ) {
        refuseMachinePrincipalAction(
            auth,
            req,
            'choose which company documents a Work uses',
            'every later run of the Work is written with them; a person changes it in the app.',
        );
        return this.kb.updateInheritanceSettings(workId, auth.userId, body);
    }

    @Get('works/:id/kb/inheritable')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Resolve effective inheritable documents for a Work',
        description:
            'Returns the merged set of org-level + Work-override documents for the legal/style/seo classes, without those `GET works/:id/kb/inheritance` leaves out. Used by agent context formatting and by the workbench overlay tab.',
    })
    @ApiQuery({ name: 'orgId', required: true })
    @ApiQuery({
        name: 'q',
        required: false,
        description: 'Only documents with these words in their title or description',
    })
    @ApiQuery({ name: 'searchBody', required: false, description: 'Look for `q` in the text too' })
    @ApiResponse({ status: 200, description: 'Effective inheritable documents' })
    async resolveInheritable(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id') workId: string,
        @Query('orgId') orgId: string,
        @Query('q') q?: string,
        @Query('searchBody') searchBody?: string,
    ) {
        // Security: `resolveInheritableDocuments` has no internal access
        // gate, and the `orgId` query param is attacker-controlled. Gate on
        // view-access to the Work and derive the org scope from the Work
        // itself so a foreign `orgId` can't leak another tenant's org docs.
        const orgScope = await this.resolveWorkOrgScope(workId, auth.userId, orgId ?? null);
        const words = inheritedSearchWords(q);
        if (!words) return this.kb.resolveInheritableDocuments(workId, orgScope);
        return this.kb.searchInheritableDocuments(workId, orgScope, {
            q: words,
            searchBody: searchBody === 'true' || searchBody === '1',
        });
    }

    /**
     * EW-639 Phase 2/e row 38c-2 — inherited-doc body endpoint.
     *
     * The catch-all segment uses `*idOrPath` instead of the legacy
     * `:idOrPath(*)` syntax: `path-to-regexp@8` (shipped with
     * NestJS 11.x via Express 5) rejects the legacy form at module-
     * init time and the API crashes on boot — the failure surfaced
     * on every push to develop's e2e workflow after row 38c-2 landed
     * (PR #998). The new syntax binds the joined remainder of the
     * URL (e.g. `legal/privacy.md`) to the `idOrPath` request param.
     * Express 5 exposes catch-all segments as an array on `req.params`;
     * we rejoin with `/` below so the service-layer heuristic still
     * resolves either a UUID or a slash-separated path.
     */
    @Get('works/:id/kb/inheritable/*idOrPath')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Read the body of one inherited (org-scope) KB document',
        description:
            'Returns the org-scope KbDocumentBodyDto rendered by the workbench detail page when the user navigates to an inherited row from the row-38a tree. Accepts either a UUID or a slash-separated path (e.g. `legal/privacy.md`). Permission gate is `ensureCanView(workId)` — anyone who can see the Work can read its inherited org docs (consistent with `resolveInheritable`).',
    })
    @ApiQuery({ name: 'orgId', required: true })
    @ApiResponse({ status: 200, description: 'Inherited KB document body' })
    @ApiResponse({ status: 404, description: 'No org-scope row at that path/id' })
    async getInheritedDocument(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id') workId: string,
        @Param('idOrPath') idOrPath: string | string[],
        @Query('orgId') orgId: string,
    ) {
        const joinedIdOrPath = Array.isArray(idOrPath) ? idOrPath.join('/') : idOrPath;
        // Security: the service gates on `ensureCanView(workId)` but trusts
        // the caller-supplied `orgId`. Validate it against the Work's real
        // org so a foreign `orgId` can't read another tenant's org doc.
        const orgScope = await this.resolveWorkOrgScope(workId, auth.userId, orgId ?? null);
        if (!orgScope) {
            // Work belongs to no organization ⇒ no inheritable org doc exists.
            throw new NotFoundException(`KB inherited document not found: ${joinedIdOrPath}`);
        }
        return this.kb.getInheritedDocument(workId, orgScope, joinedIdOrPath, auth.userId);
    }
}
