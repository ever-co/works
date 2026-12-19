import {
    ArrayMaxSize,
    IsArray,
    IsIn,
    IsInt,
    IsOptional,
    IsString,
    Matches,
    Max,
    Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import type {
    FillItemRelationsDto as IFillItemRelationsDto,
    FillItemRelationsMode,
} from '@ever-works/contracts/api';
import type { RelationsFillSelection } from '../../generators/data-generator/item-relations-fill';

const FILL_ITEM_RELATIONS_MODES: readonly FillItemRelationsMode[] = ['missing', 'all'];

/** The most item slugs one request may name. */
export const MAX_FILL_ITEM_SLUGS = 1_000;

/** The highest `limit` a request may ask for. */
export const MAX_FILL_ITEM_LIMIT = 10_000;

export class FillItemRelationsDto implements IFillItemRelationsDto {
    @ApiPropertyOptional({
        description: 'Slugs of the items to read; every item of the Work when absent',
        type: [String],
        maxItems: MAX_FILL_ITEM_SLUGS,
    })
    @IsOptional()
    @IsArray()
    @ArrayMaxSize(MAX_FILL_ITEM_SLUGS)
    @IsString({ each: true })
    // The character set `slugifyText` writes, as `UpdateItemDto.item_slug` accepts it.
    @Matches(/^[a-z0-9_-]+$/, {
        each: true,
        message: 'item_slugs must contain only lowercase letters, digits, hyphens, and underscores',
    })
    item_slugs?: string[];

    @ApiPropertyOptional({
        description:
            '`missing`: only items with no relations yet. `all`: also items that have some; new relations are added after them, 20 at most per item.',
        enum: FILL_ITEM_RELATIONS_MODES,
        default: 'missing',
    })
    @IsOptional()
    @IsIn(FILL_ITEM_RELATIONS_MODES)
    mode?: FillItemRelationsMode;

    @ApiPropertyOptional({
        description: 'The most items this run reads; every selected item when absent',
        minimum: 1,
        maximum: MAX_FILL_ITEM_LIMIT,
    })
    @IsOptional()
    @IsInt()
    @Min(1)
    @Max(MAX_FILL_ITEM_LIMIT)
    limit?: number;
}

/** The items a request asks the fill to read, `missing` mode when it names none. */
export function toRelationsFillSelection(dto: IFillItemRelationsDto): RelationsFillSelection {
    return {
        itemSlugs: dto.item_slugs,
        mode: dto.mode ?? 'missing',
        limit: dto.limit,
    };
}
