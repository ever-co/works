import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import {
    SOURCE_BACKFILL_CURSOR_MAX_CHARS,
    SOURCE_BACKFILL_DAYS,
    type SourceBackfillDays,
} from '@ever-works/contracts';

/** `POST /api/ingest/sources/:source/backfill` */
export class SourceBackfillDto {
    @ApiProperty({
        description: 'How many days back to read.',
        enum: [...SOURCE_BACKFILL_DAYS],
        example: 30,
    })
    @IsIn(SOURCE_BACKFILL_DAYS)
    days!: SourceBackfillDays;

    @ApiPropertyOptional({
        description:
            'Where to go on: the `nextCursor` of the run before, handed back as it is, with the same `days`.',
        maxLength: SOURCE_BACKFILL_CURSOR_MAX_CHARS,
    })
    @IsOptional()
    @IsString()
    @IsNotEmpty()
    @MaxLength(SOURCE_BACKFILL_CURSOR_MAX_CHARS)
    cursor?: string;
}
