import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsObject, IsOptional, Matches } from 'class-validator';
import type { SaveWorkSiteContentRequest, WorkSiteContent } from '@ever-works/contracts/api';

/** Body of `PUT /api/works/:id/site-content`. The copy itself is checked against its schema on the save. */
export class SaveWorkSiteContentDto implements SaveWorkSiteContentRequest {
    @ApiProperty({
        type: 'object',
        additionalProperties: true,
        description:
            'The whole copy as GET answered it, with your changes. A section you leave out stays as it is.',
        example: {
            name: 'Harbor Coffee',
            tagline: 'Roasted by the sea',
            description: 'Small batches, delivered weekly.',
            author: 'The Harbor Coffee team',
            finalCta: { title: 'Taste it this week', subtitle: 'The first bag is on us.' },
        },
    })
    @IsObject()
    content: WorkSiteContent;

    @ApiProperty({ description: 'The `version` GET answered with the copy you changed.' })
    @Matches(/^[a-f0-9]{64}$/, { message: 'version must be the one the copy was read with' })
    version: string;

    @ApiPropertyOptional({
        default: false,
        description: 'Open a pull request with the change instead of publishing it.',
    })
    @IsOptional()
    @IsBoolean()
    createPullRequest?: boolean;
}
