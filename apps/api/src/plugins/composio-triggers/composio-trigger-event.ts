import { randomUUID } from 'node:crypto';
import type { IngestedEventEnvelope } from '@ever-works/contracts';
import type { ComposioTriggerSubscription } from '@ever-works/agent/entities';
import {
    capped,
    httpsUrl,
    INGESTED_EVENT_ACTOR_MAX_CHARS,
    INGESTED_EVENT_SOURCE_EVENT_ID_MAX_CHARS,
    INGESTED_EVENT_SUBJECT_EXTERNAL_ID_MAX_CHARS,
    INGESTED_EVENT_TEXT_MAX_CHARS,
    INGESTED_EVENT_TITLE_MAX_CHARS,
    isoOrNow,
    nonEmpty,
} from '../../ingest/ingest-envelope.util';

/** Producing plugin id, what a person writes as the source of an event rule. */
export const COMPOSIO_EVENT_SOURCE = 'composio';

/** `ingested_events.kind` is `varchar(100)`. */
const KIND_MAX_CHARS = 100;
const TITLE_FROM_TEXT_MAX_CHARS = 120;

/**
 * Every trigger has its own payload, and the catalog has hundreds of them. These are the names the
 * common ones use, looked for at the top first and then one level down.
 */
const NESTED_FIELDS = ['data', 'preview', 'message', 'event', 'issue'];
const TITLE_FIELDS = ['subject', 'title', 'summary', 'name'];
const TEXT_FIELDS = [
    'text',
    'messageText',
    'message',
    'body',
    'description',
    'content',
    'snippet',
    'comment',
];
const URL_FIELDS = ['url', 'html_url', 'htmlUrl', 'htmlLink', 'permalink', 'webViewLink', 'link'];
const ACTOR_FIELDS = ['sender', 'from', 'author', 'createdBy', 'created_by', 'actor'];
const ACTOR_NAME_FIELDS = ['name', 'displayName', 'login', 'email'];
const ITEM_ID_FIELDS = ['messageId', 'message_id', 'issue_id', 'event_id', 'id', 'ts'];

type Fields = Record<string, unknown>;

export interface ComposioDelivery {
    subscription: Pick<
        ComposioTriggerSubscription,
        'toolkitSlug' | 'triggerSlug' | 'composioTriggerId' | 'composioConnectedAccountId'
    >;
    /** The signed `webhook-id`: the same for every attempt to deliver one event. */
    deliveryId: string;
    /** When the service says it happened. */
    timestamp: unknown;
    /** The event as the connected service describes it. Foreign text, never trusted. */
    data: unknown;
}

function isFields(value: unknown): value is Fields {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** PostgreSQL refuses a NUL character, and a refused event would be delivered again for ever. */
function readText(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    return nonEmpty(value.split('\0').join(''));
}

function readId(value: unknown): string | undefined {
    if (typeof value === 'number') return String(value);
    return readText(value);
}

function readActor(value: unknown): string | undefined {
    if (!isFields(value)) return readText(value);
    return firstOf([value], ACTOR_NAME_FIELDS, readText);
}

function readUrl(value: unknown): string | undefined {
    return httpsUrl(value);
}

function firstOf(
    places: Fields[],
    names: readonly string[],
    read: (value: unknown) => string | undefined,
): string | undefined {
    for (const place of places) {
        for (const name of names) {
            const found = read(place[name]);
            if (found) return found;
        }
    }
    return undefined;
}

function placesIn(data: unknown): Fields[] {
    if (!isFields(data)) return [];
    const nested = NESTED_FIELDS.map((name) => data[name]).filter(isFields);
    return [data, ...nested];
}

function oneLine(value: string): string {
    return value.replace(/\s+/g, ' ').trim();
}

function titleOf(places: Fields[], text: string | undefined): string | undefined {
    const title = firstOf(places, TITLE_FIELDS, readText);
    if (title) return capped(oneLine(title), INGESTED_EVENT_TITLE_MAX_CHARS);
    if (text) return capped(oneLine(text), TITLE_FROM_TEXT_MAX_CHARS);
    return undefined;
}

/** `GMAIL_NEW_GMAIL_MESSAGE` becomes `composio.gmail_new_gmail_message`. */
function kindOf(triggerSlug: string): string {
    return capped(`${COMPOSIO_EVENT_SOURCE}.${triggerSlug.toLowerCase()}`, KIND_MAX_CHARS);
}

/**
 * A verified delivery in the form every other event source uses. The owner and the trigger come from
 * our own subscription, only the description of the event from the delivery.
 */
export function toComposioEventEnvelope(delivery: ComposioDelivery): IngestedEventEnvelope {
    const { subscription, deliveryId, timestamp, data } = delivery;
    const places = placesIn(data);
    const text = firstOf(places, TEXT_FIELDS, readText);
    const title = titleOf(places, text);
    const actorName = firstOf(places, ACTOR_FIELDS, readActor);
    const sourceUrl = firstOf(places, URL_FIELDS, readUrl);
    // Two events of one item inside the time window of a rule become one Task, so an event without
    // an id of its own takes the one of the delivery.
    const itemId = firstOf(places, ITEM_ID_FIELDS, readId) ?? deliveryId;

    const payload: Record<string, unknown> = {
        toolkit: subscription.toolkitSlug,
        trigger: subscription.triggerSlug,
        triggerId: subscription.composioTriggerId,
        connectedAccountId: subscription.composioConnectedAccountId,
    };
    if (text) payload.text = capped(text, INGESTED_EVENT_TEXT_MAX_CHARS);

    const envelope: IngestedEventEnvelope = {
        id: randomUUID(),
        source: COMPOSIO_EVENT_SOURCE,
        sourceEventId: capped(deliveryId, INGESTED_EVENT_SOURCE_EVENT_ID_MAX_CHARS),
        kind: kindOf(subscription.triggerSlug),
        occurredAt: isoOrNow(readTimestamp(timestamp)),
        subject: {
            type: subscription.toolkitSlug.toLowerCase(),
            externalId: capped(itemId, INGESTED_EVENT_SUBJECT_EXTERNAL_ID_MAX_CHARS),
        },
        payload,
    };
    if (title && envelope.subject) envelope.subject.title = title;
    if (actorName)
        envelope.actor = { name: capped(oneLine(actorName), INGESTED_EVENT_ACTOR_MAX_CHARS) };
    if (sourceUrl) envelope.sourceUrl = sourceUrl;
    return envelope;
}

function readTimestamp(value: unknown): string | number | undefined {
    if (typeof value === 'string' || typeof value === 'number') return value;
    return undefined;
}
