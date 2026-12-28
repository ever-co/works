import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsUUID, ValidateIf } from 'class-validator';
import type { FeedSeenRequestDto } from '@ever-works/contracts';

/**
 * `POST /api/feed/seen` body: one of the two is required. There is no user or
 * organization field, for the same reason `FeedQueryDto` has none.
 */
export class FeedSeenDto implements FeedSeenRequestDto {
    @ApiPropertyOptional({
        description: 'The newest entry on screen. Wins when both fields are sent.',
    })
    @ValidateIf((body: FeedSeenDto) => isGiven(body.upToActivityId) || !isGiven(body.upToCreatedAt))
    @IsUUID('all')
    upToActivityId?: string;

    @ApiPropertyOptional({
        description: 'Everything up to this moment (ISO 8601), for example a page’s `asOf`.',
    })
    @ValidateIf((body: FeedSeenDto) => isGiven(body.upToCreatedAt))
    @IsISO8601({ strict: true })
    upToCreatedAt?: string;
}

function isGiven(value: unknown): boolean {
    return value !== undefined && value !== null;
}
