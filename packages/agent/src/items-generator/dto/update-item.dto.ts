import {
    ArrayMaxSize,
    IsArray,
    IsBoolean,
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsString,
    IsUrl,
    Matches,
    MaxLength,
    Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { UpdateItemDto as IUpdateItemDto } from '@ever-works/contracts/api';

export class UpdateItemDto implements IUpdateItemDto {
    @ApiProperty({ description: 'Slug of the item to update' })
    @IsString()
    @IsNotEmpty()
    // Security (path traversal): defence-in-depth at the DTO boundary, mirroring
    // `RemoveItemDto.item_slug`. `item_slug` is attacker-controlled and flows
    // into `DataRepository.getItem` / `updateItemMetadata`
    // (`path.join(dataDir, slug)`, no confinement). The service already
    // normalises it via `slugifyText`, but reject path separators / `.` here
    // too. The character set mirrors `slugifyText` output ([a-z0-9_-]) so no
    // legitimately-created slug is rejected, while `.`, `/`, `\` cannot pass.
    @Matches(/^[a-z0-9_-]+$/, {
        message: 'item_slug must contain only lowercase letters, digits, hyphens, and underscores',
    })
    item_slug: string;

    @ApiPropertyOptional({ description: 'Whether the item is featured' })
    @IsOptional()
    @IsBoolean()
    featured?: boolean;

    @ApiPropertyOptional({ description: 'Source URL for the item' })
    @IsOptional()
    @IsNotEmpty()
    @IsUrl({ require_protocol: true })
    source_url?: string;

    @ApiPropertyOptional({ description: 'Display order (0-based)', minimum: 0 })
    @IsOptional()
    @IsInt()
    @Min(0)
    order?: number;

    @ApiPropertyOptional({
        description:
            'All tags the item should have, by name. An empty list takes all of them away; left out, the item keeps its tags.',
        type: [String],
        maxItems: 50,
    })
    @IsOptional()
    @IsArray()
    @ArrayMaxSize(50)
    @IsString({ each: true })
    @MaxLength(50, { each: true })
    tags?: string[];

    @ApiPropertyOptional({
        description:
            'Price of a product as the store shows it, for example `$24.00` or `Price on request`. Only for a store Work. `null` or an empty text takes the price away; left out, the item keeps it.',
        nullable: true,
        type: String,
        maxLength: 200,
    })
    @IsOptional()
    @IsString()
    @MaxLength(200)
    price?: string | null;

    @ApiPropertyOptional({
        description: 'Whether to create a pull request for this change',
        default: false,
    })
    @IsOptional()
    @IsBoolean()
    create_pull_request?: boolean;

    @ApiPropertyOptional({
        description:
            'Long-form markdown body. When provided, replaces `data/<slug>/<slug>.md` and mirrors onto the YAML `markdown` field. Pass an empty string to clear (a stub body will be written by the generator instead on next generation).',
        maxLength: 100000,
    })
    @IsOptional()
    @IsString()
    @MaxLength(100000)
    markdown?: string;
}
