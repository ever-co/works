import type { IncomingMessage } from 'node:http';
import type { Readable, Writable } from 'node:stream';
import { PayloadTooLargeException } from '@nestjs/common';
import { AnyFilesInterceptor, type MulterModuleOptions } from '@nestjs/platform-express';
import {
    EMAIL_INBOUND_WEBHOOK_FILES_KEY,
    type EmailAttachmentLeftOut,
    type EmailInboundWebhookFile,
} from '@ever-works/plugin';
import {
    MAX_INBOUND_EMAIL_BODY_LIMIT_BYTES,
    resolveInboundEmailBodyLimit,
} from './inbound-email-body-limit';

/** Most files kept of one mail; the rest are named only. */
export const MAX_INBOUND_EMAIL_FILES = 20;

/** A provider sends each header of the mail as a field, so a normal mail has a few hundred parts at most. */
const MAX_FORM_PARTS = 2_000;

/** The longest line a mail may have, so no header name is longer. */
const MAX_FIELD_NAME_BYTES = 998;

const TOO_MANY_FILES = `over the ${MAX_INBOUND_EMAIL_FILES}-attachment limit`;
const TOO_LARGE = 'over the per-message size limit';

/** What has been read of one mail so far. */
interface MailIntake {
    readonly limit: number;
    receivedBytes: number;
    fileBytes: number;
    keptFileBytes: number;
    files: number;
}

interface IncomingFile {
    readonly fieldname: string;
    readonly originalname: string;
    readonly mimetype: string;
    readonly stream: Readable;
}

/** What the reader keeps of a file: its content in base64, or why there is none. */
interface KeptFile {
    readonly content: string;
    readonly leftOut?: EmailAttachmentLeftOut;
}

type ReceivedFile = Omit<IncomingFile, 'stream'> & KeptFile;

const intakes = new WeakMap<object, MailIntake>();

function startIntake(request: object): MailIntake {
    const intake: MailIntake = {
        // `main.ts` already warned about an unusable value when the API started.
        limit: resolveInboundEmailBodyLimit(process.env.INBOUND_EMAIL_BODY_LIMIT, () => undefined),
        receivedBytes: 0,
        fileBytes: 0,
        keptFileBytes: 0,
        files: 0,
    };
    intakes.set(request, intake);
    return intake;
}

function textBytes(intake: MailIntake): number {
    return intake.receivedBytes - intake.fileBytes;
}

/**
 * Feeds the form parser and stops it when the text alone is over the limit, or
 * the request over the ceiling. A file over the limit does not stop it: the
 * rest of the mail is still read.
 */
function readForm(request: IncomingMessage, parser: Writable): void {
    const intake = startIntake(request);
    const refuse = (): void => {
        request.off('data', count);
        request.unpipe(parser);
        parser.destroy(new PayloadTooLargeException('The mail is too large.'));
    };
    const count = (chunk: Buffer): void => {
        intake.receivedBytes += chunk.length;
        const isOverCeiling = intake.receivedBytes > MAX_INBOUND_EMAIL_BODY_LIMIT_BYTES;
        const isTextOverLimit = textBytes(intake) > intake.limit;
        if (isOverCeiling || isTextOverLimit) refuse();
    };
    const declaredBytes = Number(request.headers['content-length']);
    if (declaredBytes > MAX_INBOUND_EMAIL_BODY_LIMIT_BYTES) {
        refuse();
        return;
    }
    request.on('data', count);
    request.pipe(parser);
}

/** Keeps the files of a mail in memory, within what is left of the limit. */
const mailFileStorage = {
    _handleFile(
        request: IncomingMessage,
        file: IncomingFile,
        done: (error: Error | null, kept?: KeptFile) => void,
    ): void {
        const intake = intakes.get(request) ?? startIntake(request);
        intake.files += 1;
        let reason = intake.files > MAX_INBOUND_EMAIL_FILES ? TOO_MANY_FILES : null;
        let size = 0;
        let keptBytes = 0;
        let chunks: Buffer[] = [];

        const leaveOut = (why: string): void => {
            reason = why;
            chunks = [];
            intake.keptFileBytes -= keptBytes;
            keptBytes = 0;
        };

        file.stream.on('data', (chunk: Buffer) => {
            size += chunk.length;
            intake.fileBytes += chunk.length;
            if (reason) return;
            const mailBytes = textBytes(intake) + intake.keptFileBytes + chunk.length;
            if (mailBytes > intake.limit) {
                leaveOut(TOO_LARGE);
                return;
            }
            chunks.push(chunk);
            keptBytes += chunk.length;
            intake.keptFileBytes += chunk.length;
        });
        file.stream.on('error', done);
        file.stream.on('end', () => {
            if (reason) {
                done(null, { content: '', leftOut: { size, reason } });
                return;
            }
            done(null, { content: Buffer.concat(chunks).toString('base64') });
        });
    },

    _removeFile(_request: IncomingMessage, _file: unknown, done: (error: null) => void): void {
        done(null);
    },
};

/** `streamHandler` belongs to the form parser; Nest hands it on but does not name it in its type. */
const mailFormOptions: MulterModuleOptions & { streamHandler: typeof readForm } = {
    storage: mailFileStorage,
    limits: {
        parts: MAX_FORM_PARTS,
        fieldNameSize: MAX_FIELD_NAME_BYTES,
        fieldSize: MAX_INBOUND_EMAIL_BODY_LIMIT_BYTES,
    },
    streamHandler: readForm,
};

/**
 * Reads an inbound webhook sent as `multipart/form-data`, the form some
 * providers use for a mail with files. JSON and urlencoded webhooks pass through
 * untouched: the parsers in `main.ts` have read them.
 */
export const InboundEmailFormInterceptor = AnyFilesInterceptor(mailFormOptions);

export interface InboundWebhookRequest {
    body?: unknown;
    rawBody?: Buffer;
    /** Set for a `multipart/form-data` request only. */
    files?: unknown;
}

/** A field sent more than once counts as its last value, as in an urlencoded webhook. */
function lastText(value: unknown): string | undefined {
    const last = Array.isArray(value) ? value.at(-1) : value;
    return typeof last === 'string' ? last : undefined;
}

function toWebhookFile(file: ReceivedFile): EmailInboundWebhookFile {
    return {
        field: file.fieldname,
        filename: file.originalname,
        mimeType: file.mimetype,
        content: file.content,
        leftOut: file.leftOut,
    };
}

function formAsRawBody(body: unknown, files: readonly ReceivedFile[]): Buffer {
    const fields: Record<string, unknown> = Object.create(null);
    for (const [name, value] of Object.entries(body ?? {})) {
        const text = lastText(value);
        if (text !== undefined) fields[name] = text;
    }
    fields[EMAIL_INBOUND_WEBHOOK_FILES_KEY] = files.map(toWebhookFile);
    return Buffer.from(JSON.stringify(fields));
}

/**
 * The bytes a plugin verifies and parses: those received, or for a form with
 * files the same fields as JSON with the files beside them.
 */
export function inboundWebhookRawBody(request: InboundWebhookRequest): Buffer {
    if (request.rawBody) return request.rawBody;
    if (Array.isArray(request.files)) return formAsRawBody(request.body, request.files);
    return Buffer.from(JSON.stringify(request.body ?? {}));
}
