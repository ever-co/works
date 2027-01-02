import { ApiProperty } from '@nestjs/swagger';
import { HOME_HIDEABLE_BLOCK_IDS } from '@ever-works/contracts';
import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';

const MAX_NAMES = 50;
const MAX_NAME_LENGTH = 64;

/**
 * `PUT /api/home/preferences` body. There is no user field: the person comes from the session. A block
 * name this version does not know is left out, not refused.
 */
export class UpdateHomePreferencesDto {
    @ApiProperty({
        description:
            'Every block that is hidden from now on; an empty list shows them all. Unknown names are left out.',
        enum: HOME_HIDEABLE_BLOCK_IDS,
        isArray: true,
    })
    @IsArray()
    @ArrayMaxSize(MAX_NAMES)
    @IsString({ each: true })
    @MaxLength(MAX_NAME_LENGTH, { each: true })
    hiddenBlocks: string[];
}
