import {
    Body,
    Controller,
    Get,
    Header,
    HttpCode,
    Ip,
    Headers,
    Post,
    Query,
    UseGuards,
} from '@nestjs/common';
import { IntegrationForbiddenGuard } from '../auth/integration/integration-forbidden.guard';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { RequiredDocument } from 'terms-acceptance';
import { Public } from '../auth/decorators/public.decorator';
import { CurrentUser } from '../auth/decorators/user.decorator';
import { SessionOnlyGuard } from '../auth/guards/session-only.guard';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { AcceptTermsDto, TermsNoticeSeenDto } from './dto/terms-notice.dto';
import { TermsAcceptanceService } from './terms-acceptance.service';
import {
    TermsNoticeService,
    type PendingTermsDocument,
    type TermsNoticeDates,
} from './terms-notice.service';

/** What is on file after an acceptance. */
export interface AcceptedTermsDocument {
    documentId: string;
    version: string;
    acceptedAt: string;
}

@ApiTags('terms')
// `api/terms`, not `terms`. There is no `setGlobalPrefix` in this app — every
// controller carries the `api/` segment itself (`@Controller('api')`,
// `@Controller('api/billing')`, …). This one did not, so it was served at
// `/terms/required` while every consumer reaches the API through the web's
// `API_URL`, which `constants.ts` guarantees ends in `/api`:
//
//     export const API_URL = apiUrl.endsWith('/api') ? apiUrl : `${apiUrl}/api`;
//
// so `serverFetch('/terms/required')` asked for `/api/terms/required` and got a
// 404. The register page swallowed that, handed the form an empty document
// list, and the form correctly refused to let anyone accept terms it could not
// identify — disabling the checkbox and blocking every signup.
@Controller('api/terms')
// EW-P1-2 — integration keys (`ew_int_…`) can never call these routes.
@UseGuards(IntegrationForbiddenGuard)
export class TermsController {
    constructor(
        private readonly termsAcceptanceService: TermsAcceptanceService,
        private readonly termsNoticeService: TermsNoticeService,
    ) {}

    /**
     * The legal documents a new account must accept, as currently published.
     *
     * Public by necessity — the signup form reads it before any account exists.
     *
     * Serving this rather than hard-coding versions in the client is what makes
     * the value that gates the submit button and the value that is posted back
     * the same object. Dropping it becomes a visible act rather than an
     * omission, which is how the checkbox came to be decorative in the first
     * place.
     */
    @Public()
    @Get('required')
    @ApiOperation({
        summary: 'List the legal documents a new account must accept',
        description:
            'Returns documentId, version, sha256 and locale per document, straight from the published legal corpus.',
    })
    @ApiResponse({ status: 200, description: 'Required documents' })
    getRequired(@Query('locale') locale?: string): RequiredDocument[] {
        return this.termsAcceptanceService.getRequiredDocuments(locale);
    }

    @Get('pending')
    @UseGuards(SessionOnlyGuard)
    @Header('Cache-Control', 'private, no-store')
    @ApiBearerAuth('JWT-auth')
    @ApiOperation({
        summary: 'List the new Terms the signed-in person has not accepted',
        description:
            'Empty unless the installation announces a version (TERMS_UPDATE_NOTICE_*). Each document carries when the person first saw the notice and from which day it applies to them. Reading it records nothing.',
    })
    @ApiResponse({ status: 200, description: 'The documents still to accept.' })
    @ApiResponse({ status: 403, description: 'Not a signed-in session.' })
    getPending(
        @CurrentUser() auth: AuthenticatedUser,
        @Query('locale') locale?: string,
    ): Promise<PendingTermsDocument[]> {
        return this.termsNoticeService.pendingFor(auth.userId, locale);
    }

    @Post('seen')
    @HttpCode(200)
    @UseGuards(SessionOnlyGuard)
    @ApiBearerAuth('JWT-auth')
    @ApiOperation({
        summary: 'Record that the signed-in person saw the notice about new Terms',
        description: 'The first time counts: a repeated call answers the date on file.',
    })
    @ApiResponse({ status: 200, description: 'When it was first seen, and when it applies.' })
    @ApiResponse({ status: 400, description: 'Nothing is announced about that version.' })
    @ApiResponse({ status: 403, description: 'Not a signed-in session.' })
    markSeen(
        @CurrentUser() auth: AuthenticatedUser,
        @Body() body: TermsNoticeSeenDto,
    ): Promise<TermsNoticeDates> {
        return this.termsNoticeService.markSeen(auth.userId, body);
    }

    /** Accepting is the person's own act, so no key or token of theirs can do it for them. */
    @Post('accept')
    @UseGuards(SessionOnlyGuard)
    @ApiBearerAuth('JWT-auth')
    @ApiOperation({
        summary: 'Record that the signed-in person accepts legal documents required now',
        description: 'A repeated call answers the acceptance on file.',
    })
    @ApiResponse({ status: 201, description: 'What is on file, one entry per document.' })
    @ApiResponse({ status: 400, description: 'A document is not one that is required now.' })
    @ApiResponse({ status: 403, description: 'Not a signed-in session.' })
    async accept(
        @CurrentUser() auth: AuthenticatedUser,
        @Body() body: AcceptTermsDto,
        @Ip() ip?: string,
        @Headers('user-agent') userAgent?: string,
    ): Promise<AcceptedTermsDocument[]> {
        this.termsAcceptanceService.assertClaimsAreRequired(body.terms);
        const records = await this.termsAcceptanceService.record(auth.userId, body.terms, {
            method: 'api',
            ip: ip ?? null,
            userAgent: userAgent ?? null,
        });
        return records.map(({ documentId, version, acceptedAt }) => ({
            documentId,
            version,
            acceptedAt,
        }));
    }
}
