import { Body, Controller, Get, Header, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { HomePreferencesService } from '@ever-works/agent/home';
import type { HomePreferencesDto } from '@ever-works/contracts';
import { CurrentUser } from '../auth/decorators/user.decorator';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { UpdateHomePreferencesDto } from './dto/home-preferences.dto';

/**
 * Home (AW-19): the blocks a person has hidden on their own Home.
 *
 * **Security:** nobody can name another person: the owner is the authenticated session.
 * Authentication is the global `AuthSessionGuard`.
 */
@ApiTags('Home')
@ApiBearerAuth('JWT-auth')
@Controller('api/home/preferences')
export class HomePreferencesController {
    constructor(private readonly preferences: HomePreferencesService) {}

    @Get()
    @Header('Cache-Control', 'private, no-store')
    @ApiOperation({
        summary: 'Read which blocks of Home are hidden',
        description:
            'The blocks the signed-in person has hidden, in every Organization. Empty when every block is shown.',
    })
    @ApiResponse({ status: 200, description: 'The hidden blocks.' })
    @ApiResponse({ status: 401, description: 'No session.' })
    get(@CurrentUser() auth: AuthenticatedUser): Promise<HomePreferencesDto> {
        return this.preferences.get(auth.userId);
    }

    @Put()
    @Throttle({ long: { limit: 60, ttl: 60_000 } })
    @ApiOperation({
        summary: 'Hide or show blocks of Home',
        description:
            'Replaces the hidden blocks of the signed-in person and answers what was saved. The counters of today cannot be hidden.',
    })
    @ApiResponse({ status: 200, description: 'The hidden blocks as saved.' })
    @ApiResponse({ status: 400, description: 'hiddenBlocks is not a list of names.' })
    @ApiResponse({ status: 401, description: 'No session.' })
    update(
        @CurrentUser() auth: AuthenticatedUser,
        @Body() body: UpdateHomePreferencesDto,
    ): Promise<HomePreferencesDto> {
        return this.preferences.setHiddenBlocks(auth.userId, body.hiddenBlocks);
    }
}
