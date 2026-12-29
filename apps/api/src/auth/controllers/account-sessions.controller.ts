import {
    Controller,
    Delete,
    Get,
    Header,
    HttpCode,
    HttpStatus,
    Param,
    Post,
    Request,
    UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ActivityLogService } from '@ever-works/agent/activity-log';
import { ActivityActionType, ActivityStatus } from '@ever-works/agent/entities';
import { trustedClientIp } from '../../config/trust-proxy';
import { AccountSessionListDto, EndedSessionsDto } from '../dto/account-session.dto';
import { SessionOnlyGuard } from '../guards/session-only.guard';
import { IntegrationForbiddenGuard } from '../integration/integration-forbidden.guard';
import { toHeaders } from '../providers/request-headers';
import { AccountSessionsService } from '../services/account-sessions.service';
import type { AuthenticatedUser } from '../types/auth.types';

/** What these handlers read from the request; `AuthSessionGuard` has put the user on it. */
interface SignedInRequest {
    user: AuthenticatedUser;
    headers: Record<string, string | string[] | undefined>;
    ip?: string;
    socket?: { remoteAddress?: string };
}

/**
 * Where the signed-in person is signed in. Only a session of their own may ask: an API key or
 * an assistant acting for them is refused, so neither can sign the person out.
 */
@ApiTags('Auth')
@ApiBearerAuth('JWT-auth')
@ApiResponse({ status: 403, description: '`session_required`' })
@Controller('api/auth/sessions')
@UseGuards(IntegrationForbiddenGuard, SessionOnlyGuard)
export class AccountSessionsController {
    constructor(
        private readonly sessions: AccountSessionsService,
        private readonly activityLogService: ActivityLogService,
    ) {}

    @Get()
    @Header('Cache-Control', 'private, no-store')
    @ApiOperation({ summary: 'Where the account is signed in' })
    @ApiResponse({ status: 200, type: AccountSessionListDto })
    async list(@Request() req: SignedInRequest): Promise<AccountSessionListDto> {
        return this.sessions.list(req.user.userId, toHeaders(req.headers));
    }

    @Post('sign-out-others')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: 'Sign out everywhere except in the current session' })
    @ApiResponse({ status: 200, type: EndedSessionsDto })
    @ApiResponse({ status: 409, description: 'The current session is not known. None was ended.' })
    async signOutOthers(@Request() req: SignedInRequest): Promise<EndedSessionsDto> {
        const ended = await this.sessions.endOthers(req.user.userId, toHeaders(req.headers));
        this.logSignOut(req, 'user.logout_others', 'Signed out from all other devices');
        return { ended };
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiParam({ name: 'id', description: 'The session, as `GET /api/auth/sessions` names it.' })
    @ApiOperation({ summary: 'Sign out one session of the account' })
    @ApiResponse({ status: 204, description: 'Signed out.' })
    @ApiResponse({ status: 404, description: 'No such open session on this account.' })
    async signOut(@Param('id') id: string, @Request() req: SignedInRequest): Promise<void> {
        await this.sessions.end(req.user.userId, id);
        this.logSignOut(req, 'user.logout_device', 'Signed out one device');
    }

    private logSignOut(req: SignedInRequest, action: string, summary: string): void {
        const userAgent = req.headers['user-agent'];
        this.activityLogService
            .log({
                userId: req.user.userId,
                actionType: ActivityActionType.USER_LOGIN,
                action,
                status: ActivityStatus.COMPLETED,
                summary,
                ipAddress: trustedClientIp(req),
                userAgent: Array.isArray(userAgent) ? userAgent[0] : userAgent,
            })
            .catch(() => {});
    }
}
