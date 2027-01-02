import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsObject, IsOptional, IsString, IsNotEmpty } from 'class-validator';

export class CreateComposioTriggerDto {
    @ApiProperty({ description: 'Composio toolkit slug (e.g. GMAIL).' })
    @IsString()
    @IsNotEmpty()
    toolkitSlug!: string;

    @ApiProperty({ description: 'Composio trigger slug (e.g. GMAIL_NEW_EMAIL).' })
    @IsString()
    @IsNotEmpty()
    triggerSlug!: string;

    @ApiProperty({ description: 'Composio connected-account id (`ca_*`) the trigger binds to.' })
    @IsString()
    @IsNotEmpty()
    composioConnectedAccountId!: string;

    @ApiPropertyOptional({
        description: 'Per-trigger config (filters, polling cadence) — passed through to Composio.',
    })
    @IsOptional()
    @IsObject()
    config?: Record<string, unknown>;
}

export class ComposioTriggerDto {
    @ApiProperty() id!: string;
    @ApiProperty() toolkitSlug!: string;
    @ApiProperty() triggerSlug!: string;
    @ApiProperty() composioTriggerId!: string;
    @ApiProperty() composioConnectedAccountId!: string;
    @ApiProperty() enabled!: boolean;
    @ApiProperty() deliveriesReceived!: number;
    @ApiProperty() deliveriesRejected!: number;
    @ApiPropertyOptional({ type: String }) lastFiredAt?: string | null;
    @ApiProperty() createdAt!: string;
}

export class ComposioTriggerListDto {
    @ApiProperty({ type: [ComposioTriggerDto] })
    items!: ComposioTriggerDto[];
}

export const COMPOSIO_TRIGGER_FIELD_KINDS = [
    'text',
    'integer',
    'number',
    'boolean',
    'choice',
    'list',
    'json',
] as const;

export type ComposioTriggerFieldKind = (typeof COMPOSIO_TRIGGER_FIELD_KINDS)[number];

export class ComposioTriggerFieldDto {
    @ApiProperty({ description: 'Key of the value in `config` of the create request.' })
    name!: string;

    @ApiProperty() label!: string;
    @ApiPropertyOptional() description?: string;

    @ApiProperty({
        enum: COMPOSIO_TRIGGER_FIELD_KINDS,
        description:
            '`list` is an array of strings. `json` is every shape without a field of its own.',
    })
    kind!: ComposioTriggerFieldKind;

    @ApiProperty() required!: boolean;

    @ApiPropertyOptional({
        type: 'array',
        items: { oneOf: [{ type: 'string' }, { type: 'number' }] },
        description: 'The allowed values of a `choice` field.',
    })
    choices?: Array<string | number>;

    @ApiPropertyOptional({
        description: 'What Composio uses when the value is left out.',
        oneOf: [
            { type: 'string' },
            { type: 'number' },
            { type: 'boolean' },
            { type: 'array', items: { type: 'string' } },
        ],
    })
    defaultValue?: string | number | boolean | string[];
}

export class ComposioTriggerTypeDto {
    @ApiProperty({ description: 'Slug to create the trigger with.' }) slug!: string;
    @ApiProperty() name!: string;
    @ApiPropertyOptional() description?: string;

    @ApiProperty({
        description:
            'True when the event only arrives after a Composio webhook address was registered with the service itself.',
    })
    needsWebhookSetup!: boolean;

    @ApiProperty({ type: [ComposioTriggerFieldDto] })
    fields!: ComposioTriggerFieldDto[];
}

export class ComposioTriggerTypeListDto {
    @ApiProperty({ type: [ComposioTriggerTypeDto] })
    items!: ComposioTriggerTypeDto[];
}
