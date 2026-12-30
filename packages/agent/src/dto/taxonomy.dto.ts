import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, IsOptional, IsNumber, MaxLength, Min } from 'class-validator';
import { sanitizeName, sanitizeDescription } from '../utils/sanitize.util';

// Category DTOs

/**
 * Hard cap on inline SVG payload size — matches `MAX_SVG_LENGTH` in
 * `services/category-icon/svg-sanitizer.ts`. Keep these aligned so the
 * DTO rejects oversized payloads at the API boundary with a clear 400
 * instead of silently falling through to the sanitizer's `too-large`
 * branch (which surfaces as a generic fallback icon downstream).
 */
const MAX_ICON_SVG_LENGTH = 4000;

export class CreateCategoryDto {
    @ApiProperty({ description: 'Name of the category, unique in the work', maxLength: 100 })
    @IsString()
    @MaxLength(100)
    @Transform(({ value }) => (typeof value === 'string' ? sanitizeName(value, 100) : value))
    name: string;

    @ApiPropertyOptional({ description: 'What belongs in the category', maxLength: 500 })
    @IsString()
    @IsOptional()
    @MaxLength(500)
    @Transform(({ value }) => (typeof value === 'string' ? sanitizeDescription(value, 500) : value))
    description?: string;

    @ApiPropertyOptional({ description: 'Address of an icon image', maxLength: 500 })
    @IsString()
    @IsOptional()
    @MaxLength(500)
    icon_url?: string;

    @ApiPropertyOptional({
        description: 'Icon as inline SVG markup; an empty text removes it',
        maxLength: MAX_ICON_SVG_LENGTH,
    })
    @IsString()
    @IsOptional()
    @MaxLength(MAX_ICON_SVG_LENGTH)
    icon_svg?: string;

    /** Null and a field that is left out both mean: no priority. */
    @ApiPropertyOptional({
        description: 'Place in lists, lower numbers first; null or left out means last',
        type: Number,
        nullable: true,
        minimum: 0,
    })
    @IsNumber()
    @IsOptional()
    @Min(0)
    priority?: number | null;
}

export class UpdateCategoryDto {
    @ApiPropertyOptional({
        description: 'New name of the category, unique in the work',
        maxLength: 100,
    })
    @IsString()
    @IsOptional()
    @MaxLength(100)
    @Transform(({ value }) => (typeof value === 'string' ? sanitizeName(value, 100) : value))
    name?: string;

    @ApiPropertyOptional({ description: 'What belongs in the category', maxLength: 500 })
    @IsString()
    @IsOptional()
    @MaxLength(500)
    @Transform(({ value }) => (typeof value === 'string' ? sanitizeDescription(value, 500) : value))
    description?: string;

    @ApiPropertyOptional({ description: 'Address of an icon image', maxLength: 500 })
    @IsString()
    @IsOptional()
    @MaxLength(500)
    icon_url?: string;

    @ApiPropertyOptional({
        description: 'Icon as inline SVG markup; an empty text removes it',
        maxLength: MAX_ICON_SVG_LENGTH,
    })
    @IsString()
    @IsOptional()
    @MaxLength(MAX_ICON_SVG_LENGTH)
    icon_svg?: string;

    /** Null removes the priority. Left out, it stays as it is. */
    @ApiPropertyOptional({
        description: 'Place in lists, lower numbers first; null removes it',
        type: Number,
        nullable: true,
        minimum: 0,
    })
    @IsNumber()
    @IsOptional()
    @Min(0)
    priority?: number | null;
}

// Collection DTOs

export class CreateCollectionDto {
    @ApiProperty({ description: 'Name of the collection, unique in the work', maxLength: 100 })
    @IsString()
    @MaxLength(100)
    @Transform(({ value }) => (typeof value === 'string' ? sanitizeName(value, 100) : value))
    name: string;

    @ApiPropertyOptional({ description: 'What belongs in the collection', maxLength: 500 })
    @IsString()
    @IsOptional()
    @MaxLength(500)
    @Transform(({ value }) => (typeof value === 'string' ? sanitizeDescription(value, 500) : value))
    description?: string;

    @ApiPropertyOptional({ description: 'Address of an icon image', maxLength: 500 })
    @IsString()
    @IsOptional()
    @MaxLength(500)
    icon_url?: string;

    @ApiPropertyOptional({
        description: 'Icon as inline SVG markup; an empty text removes it',
        maxLength: MAX_ICON_SVG_LENGTH,
    })
    @IsString()
    @IsOptional()
    @MaxLength(MAX_ICON_SVG_LENGTH)
    icon_svg?: string;

    /** Null and a field that is left out both mean: no priority. */
    @ApiPropertyOptional({
        description: 'Place in lists, lower numbers first; null or left out means last',
        type: Number,
        nullable: true,
        minimum: 0,
    })
    @IsNumber()
    @IsOptional()
    @Min(0)
    priority?: number | null;
}

export class UpdateCollectionDto {
    @ApiPropertyOptional({
        description: 'New name of the collection, unique in the work',
        maxLength: 100,
    })
    @IsString()
    @IsOptional()
    @MaxLength(100)
    @Transform(({ value }) => (typeof value === 'string' ? sanitizeName(value, 100) : value))
    name?: string;

    @ApiPropertyOptional({ description: 'What belongs in the collection', maxLength: 500 })
    @IsString()
    @IsOptional()
    @MaxLength(500)
    @Transform(({ value }) => (typeof value === 'string' ? sanitizeDescription(value, 500) : value))
    description?: string;

    @ApiPropertyOptional({ description: 'Address of an icon image', maxLength: 500 })
    @IsString()
    @IsOptional()
    @MaxLength(500)
    icon_url?: string;

    @ApiPropertyOptional({
        description: 'Icon as inline SVG markup; an empty text removes it',
        maxLength: MAX_ICON_SVG_LENGTH,
    })
    @IsString()
    @IsOptional()
    @MaxLength(MAX_ICON_SVG_LENGTH)
    icon_svg?: string;

    /** Null removes the priority. Left out, it stays as it is. */
    @ApiPropertyOptional({
        description: 'Place in lists, lower numbers first; null removes it',
        type: Number,
        nullable: true,
        minimum: 0,
    })
    @IsNumber()
    @IsOptional()
    @Min(0)
    priority?: number | null;
}

// Tag DTOs

export class CreateTagDto {
    @ApiProperty({ description: 'Name of the tag, unique in the work', maxLength: 50 })
    @IsString()
    @MaxLength(50)
    @Transform(({ value }) => (typeof value === 'string' ? sanitizeName(value, 50) : value))
    name: string;
}

export class UpdateTagDto {
    @ApiPropertyOptional({
        description: 'New name of the tag, unique in the work',
        maxLength: 50,
    })
    @IsString()
    @IsOptional()
    @MaxLength(50)
    @Transform(({ value }) => (typeof value === 'string' ? sanitizeName(value, 50) : value))
    name?: string;
}
