import {
    ArrayMaxSize,
    ArrayMinSize,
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
    Validate,
    ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { UpdateItemDto as IUpdateItemDto } from '@ever-works/contracts/api';
import { IsNotSsrfUrlConstraint } from './is-not-ssrf-url.constraint';

/** An empty address takes the logo away, so only a filled one has to be an address. */
function hasLogoAddress(update: UpdateItemDto): boolean {
    const logo = update.brand_logo_url;
    return logo !== undefined && logo !== null && logo !== '';
}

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

    @ApiPropertyOptional({
        description:
            'New name. The slug stays as it is, so links to the item keep working. Left out, the item keeps its name.',
        maxLength: 200,
    })
    @IsOptional()
    @IsString()
    @Matches(/\S/, { message: 'name must not be empty' })
    @MaxLength(200)
    name?: string;

    @ApiPropertyOptional({
        description: 'New description. Left out, the item keeps its description.',
        maxLength: 5000,
    })
    @IsOptional()
    @IsString()
    @Matches(/\S/, { message: 'description must not be empty' })
    @MaxLength(5000)
    description?: string;

    @ApiPropertyOptional({
        description:
            'All categories the item should have, at least one. Left out, the item keeps its categories.',
        type: [String],
    })
    @IsOptional()
    @IsArray()
    @ArrayMinSize(1)
    @IsString({ each: true })
    @Matches(/\S/, { each: true, message: 'each category must have a name' })
    @MaxLength(200, { each: true })
    categories?: string[];

    @ApiPropertyOptional({
        description: 'Brand name. An empty text takes the brand away; left out, it stays.',
        maxLength: 200,
    })
    @IsOptional()
    @IsString()
    @MaxLength(200)
    brand?: string;

    @ApiPropertyOptional({
        description:
            'Address of the brand logo. An empty text takes the logo away; left out, it stays.',
        example: 'https://example.com/logo.png',
    })
    @ValidateIf(hasLogoAddress)
    @IsUrl({ protocols: ['http', 'https'], require_tld: true })
    @Validate(IsNotSsrfUrlConstraint)
    brand_logo_url?: string;

    @ApiPropertyOptional({
        description:
            'Addresses of all images the item should have. An empty list takes all of them away; left out, the item keeps its images.',
        type: [String],
    })
    @IsOptional()
    @IsArray()
    @IsUrl({ protocols: ['http', 'https'], require_tld: true }, { each: true })
    @Validate(IsNotSsrfUrlConstraint, { each: true })
    images?: string[];

    @ApiPropertyOptional({
        description:
            'Id of the collection the item is put in, for example `editors-picks`. The Work must have it. An empty text takes the item out of its collection; left out, it stays where it is.',
        maxLength: 200,
    })
    @IsOptional()
    @IsString()
    @MaxLength(200)
    collection?: string;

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
