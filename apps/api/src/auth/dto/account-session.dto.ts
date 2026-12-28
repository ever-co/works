import { ApiProperty } from '@nestjs/swagger';

/** One place the signed-in person is signed in. Never the session's token, hash or address. */
export class AccountSessionDto {
    @ApiProperty({ description: 'Names the session for `DELETE /api/auth/sessions/{id}`.' })
    id: string;

    @ApiProperty({
        type: String,
        nullable: true,
        description: '`null` when the app that signed in did not name a known browser.',
        example: 'Firefox',
    })
    browser: string | null;

    @ApiProperty({ type: String, nullable: true, example: 'Windows' })
    system: string | null;

    @ApiProperty({ type: String, format: 'date-time' })
    signedInAt: Date;

    @ApiProperty({
        type: String,
        format: 'date-time',
        description: 'Exact to about ten minutes.',
    })
    lastUsedAt: Date;

    @ApiProperty({ description: 'Whether this request came from this session.' })
    current: boolean;
}

export class AccountSessionListDto {
    @ApiProperty({
        type: [AccountSessionDto],
        description: 'The current session first, then the most recently used.',
    })
    items: AccountSessionDto[];

    @ApiProperty({
        description: 'How many sessions are open. `items` holds at most the 100 last used.',
    })
    total: number;
}

export class EndedSessionsDto {
    @ApiProperty({ description: 'How many sessions were ended.' })
    ended: number;
}
