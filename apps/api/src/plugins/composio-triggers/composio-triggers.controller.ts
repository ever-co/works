import {
    BadRequestException,
    Body,
    Controller,
    Delete,
    Get,
    Headers,
    HttpCode,
    HttpStatus,
    Logger,
    NotFoundException,
    Param,
    ParseUUIDPipe,
    Post,
    Query,
    Req,
    UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { EventIngestService } from '@ever-works/agent/ingest';
import { AuthSessionGuard, CurrentUser } from '../../auth';
import { Public } from '@src/auth/decorators/public.decorator';
import type { AuthenticatedUser } from '@src/auth/types/auth.types';
import { ComposioTriggersService } from './composio-triggers.service';
import { ComposioService, type ComposioTriggerType } from '../composio/composio.service';
import { toComposioEventEnvelope } from './composio-trigger-event';
import { readTriggerFields } from './composio-trigger-fields';
import {
    ComposioTriggerDto,
    ComposioTriggerListDto,
    ComposioTriggerTypeDto,
    ComposioTriggerTypeListDto,
    CreateComposioTriggerDto,
} from './dto/composio-trigger.dto';
import type { ComposioTriggerSubscription } from '@ever-works/agent/entities';

@ApiTags('Composio Triggers')
@Controller('api/plugins/composio')
export class ComposioTriggersController {
    private readonly logger = new Logger(ComposioTriggersController.name);

    constructor(
        private readonly triggers: ComposioTriggersService,
        private readonly composio: ComposioService,
        private readonly eventIngestService: EventIngestService,
    ) {}

    @Get('triggers')
    @ApiBearerAuth('JWT-auth')
    @UseGuards(AuthSessionGuard)
    @ApiOperation({ summary: "List the caller's Composio triggers" })
    @ApiResponse({ status: 200, type: ComposioTriggerListDto })
    async list(@CurrentUser() auth: AuthenticatedUser): Promise<ComposioTriggerListDto> {
        const rows = await this.triggers.list(auth.userId);
        return { items: rows.map((row) => toDto(row)) };
    }

    @Get('trigger-types')
    @ApiBearerAuth('JWT-auth')
    @UseGuards(AuthSessionGuard)
    @ApiOperation({
        summary: 'List the events of a Composio toolkit',
        description:
            'What a trigger can wait for in one toolkit, and the settings each event takes. The values go into `config` of `POST /api/plugins/composio/triggers`.',
    })
    @ApiQuery({ name: 'toolkit', description: 'Composio toolkit slug (e.g. gmail).' })
    @ApiResponse({ status: 200, type: ComposioTriggerTypeListDto })
    async listTypes(
        @CurrentUser() auth: AuthenticatedUser,
        @Query('toolkit') toolkit?: string,
    ): Promise<ComposioTriggerTypeListDto> {
        const toolkitSlug = typeof toolkit === 'string' ? toolkit.trim() : '';
        if (toolkitSlug === '') {
            throw new BadRequestException('Name the toolkit, for example ?toolkit=gmail');
        }
        const types = await this.composio.listTriggerTypes(auth.userId, toolkitSlug);
        return { items: types.map(toTypeDto) };
    }

    @Post('triggers')
    @ApiBearerAuth('JWT-auth')
    @UseGuards(AuthSessionGuard)
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({
        summary: 'Create a Composio trigger subscription',
        description:
            'Enables the trigger upstream on Composio (`triggers.create` via the official SDK) and stores the subscription keyed by the returned `tg_*` id. Composio signs inbound deliveries with the project webhook secret (configured under Settings → Plugins → Composio), which the `/webhook` endpoint verifies via the SDK.',
    })
    @ApiResponse({ status: 201, type: ComposioTriggerDto })
    @ApiResponse({ status: 409, description: 'The caller already has a trigger for this event.' })
    async create(
        @CurrentUser() auth: AuthenticatedUser,
        @Body() body: CreateComposioTriggerDto,
    ): Promise<ComposioTriggerDto> {
        await this.triggers.assertEventIsFree(auth.userId, body);
        // Enable the trigger upstream on Composio first, then persist the
        // row keyed by the real `tg_*` id so webhook deliveries (which
        // carry that id) resolve back to this subscription.
        const { triggerId } = await this.composio.createTrigger(auth.userId, {
            triggerSlug: body.triggerSlug,
            connectedAccountId: body.composioConnectedAccountId,
            config: body.config ?? undefined,
        });
        const row = await this.saveTrigger(auth.userId, triggerId, body);
        return toDto(row);
    }

    /**
     * A trigger without a row would stay enabled on Composio with nobody here who can delete it. Of
     * two requests at once Composio may give both the same trigger, so one that has a row stays.
     */
    private async saveTrigger(
        userId: string,
        triggerId: string,
        body: CreateComposioTriggerDto,
    ): Promise<ComposioTriggerSubscription> {
        try {
            return await this.triggers.create(userId, triggerId, body);
        } catch (error) {
            const saved = await this.triggers.findByComposioTriggerId(triggerId);
            if (!saved) await this.composio.deleteTrigger(userId, triggerId);
            await this.triggers.assertEventIsFree(userId, body);
            throw error;
        }
    }

    @Delete('triggers/:id')
    @ApiBearerAuth('JWT-auth')
    @UseGuards(AuthSessionGuard)
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Delete a Composio trigger subscription' })
    async remove(
        @CurrentUser() auth: AuthenticatedUser,
        @Param('id', new ParseUUIDPipe()) id: string,
    ): Promise<void> {
        const composioTriggerId = await this.triggers.remove(auth.userId, id);
        // Best-effort upstream teardown — the local row is already gone; a
        // failed upstream delete (e.g. trigger already removed) is logged
        // and swallowed inside the service.
        if (composioTriggerId) {
            await this.composio.deleteTrigger(auth.userId, composioTriggerId);
        }
    }

    @Public()
    @Post('webhook')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Composio webhook receiver',
        description:
            'Inbound Composio webhook deliveries land here. The handler resolves the subscription by the `tg_*` trigger id in the payload, then verifies the delivery via the official Composio SDK (`triggers.verifyWebhook`) using the project webhook secret + the `webhook-id` / `webhook-signature` / `webhook-timestamp` headers. An accepted delivery becomes an event of the owner of the trigger, once per `webhook-id`. Returns 200 on accept so Composio does not retry; 401 when verification fails, 404 for an unknown trigger, 500 when the event could not be saved, so that Composio sends it again.',
    })
    async webhook(
        @Req() req: { rawBody?: string },
        @Body() body: ComposioWebhookPayload,
        @Headers() headers: Record<string, string>,
    ): Promise<{ ok: true }> {
        const triggerId = extractComposioTriggerId(body);
        if (!triggerId) {
            throw new BadRequestException('Missing trigger id in webhook payload');
        }
        if (!req.rawBody) {
            throw new BadRequestException('Missing raw webhook payload');
        }

        const subscription = await this.triggers.findByComposioTriggerId(triggerId);
        if (!subscription) {
            // Hide trigger existence — return 404 without a body. Composio
            // treats 4xx as a permanent failure and will not retry.
            throw new NotFoundException();
        }

        let verified: { payload: unknown };
        try {
            // Verify against the OWNING user's project webhook secret — the
            // webhook is @Public(), so the user is resolved from the trigger
            // id, not an auth token. Fails closed when no secret is set.
            verified = await this.composio.verifyWebhook(subscription.userId, {
                id: headers['webhook-id'] ?? '',
                rawBody: req.rawBody,
                signature: headers['webhook-signature'] ?? '',
                timestamp: headers['webhook-timestamp'] ?? '',
            });
        } catch (error) {
            await this.triggers.recordDelivery(subscription.id, 'rejected');
            throw error;
        }

        // A failure here is not caught: Composio sends the delivery again, and the same
        // `webhook-id` never becomes a second event.
        const { rejected } = await this.eventIngestService.ingest(subscription.userId, [
            toComposioEventEnvelope({
                subscription,
                deliveryId: headers['webhook-id'] ?? '',
                timestamp: body.timestamp,
                data: eventDataOf(verified.payload),
            }),
        ]);
        if (rejected > 0) {
            this.logger.warn(
                `A delivery of trigger ${subscription.id} (${subscription.triggerSlug}) could not become an event`,
            );
        }
        await this.triggers.recordDelivery(subscription.id, 'accepted');
        return { ok: true };
    }
}

/** The SDK gives every version of a delivery the same form, with the event itself in `payload`. */
function eventDataOf(verifiedPayload: unknown): unknown {
    if (verifiedPayload === null || typeof verifiedPayload !== 'object') return undefined;
    return (verifiedPayload as { payload?: unknown }).payload;
}

interface ComposioWebhookPayload {
    trigger_id?: string;
    triggerId?: string;
    metadata?: { trigger_id?: string };
    timestamp?: unknown;
    [key: string]: unknown;
}

/**
 * Extract the `tg_*` trigger id from a Composio webhook payload. V3
 * nests it under `metadata.trigger_id`; legacy V1/V2 carry it top-level
 * as `trigger_id` / `triggerId`.
 */
function extractComposioTriggerId(body: ComposioWebhookPayload | undefined): string | undefined {
    const candidate = body?.metadata?.trigger_id ?? body?.trigger_id ?? body?.triggerId;
    return typeof candidate === 'string' && candidate.length > 0 ? candidate : undefined;
}

function toDto(row: ComposioTriggerSubscription): ComposioTriggerDto {
    return {
        id: row.id,
        toolkitSlug: row.toolkitSlug,
        triggerSlug: row.triggerSlug,
        composioTriggerId: row.composioTriggerId,
        composioConnectedAccountId: row.composioConnectedAccountId,
        enabled: row.enabled,
        deliveriesReceived: row.deliveriesReceived,
        deliveriesRejected: row.deliveriesRejected,
        lastFiredAt: row.lastFiredAt ? row.lastFiredAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
    };
}

function toTypeDto(type: ComposioTriggerType): ComposioTriggerTypeDto {
    const dto: ComposioTriggerTypeDto = {
        slug: type.slug,
        name: type.name || type.slug,
        needsWebhookSetup: type.requiresWebhookEndpointSetup === true,
        fields: readTriggerFields(type.config),
    };
    if (type.description) dto.description = type.description;
    return dto;
}
