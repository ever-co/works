// Real multipart requests against the real route, facade and Mailgun plugin. Only the mail
// service, the address book and what receives the parsed mail are doubles.
jest.mock('@ever-works/agent/facades', () => ({
    EmailFacadeService: class EmailFacadeService {},
    FacadeError: jest.requireActual('../../../../packages/agent/src/facades/base.facade')
        .FacadeError,
}));
jest.mock('@ever-works/agent/notifications', () => ({
    AGENT_INBOUND_EMAIL_DISPATCHER: 'AGENT_INBOUND_EMAIL_DISPATCHER',
}));
jest.mock('@ever-works/agent/database', () => ({}));
jest.mock('@ever-works/agent/email', () => ({ EmailDraftService: class EmailDraftService {} }));
jest.mock('./templates/render', () => ({ renderTemplate: jest.fn(), listTemplates: jest.fn() }));
jest.mock('../auth', () => ({
    CurrentUser: () => () => undefined,
    Public: () => () => undefined,
    AuthSessionGuard: class AuthSessionGuard {},
}));

import { createHmac, randomUUID } from 'node:crypto';
import { type INestApplication, Logger } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { EmailFacadeService } from '@ever-works/agent/facades';
import { AuthSessionGuard } from '../auth';
import { FacadeExceptionFilter } from '../common/filters/facade-exception.filter';
import { MultipartNamesModule } from '../uploads/multipart-names.module';
import { EmailController } from './email.controller';
import { EmailService } from './email.service';
import { MAX_INBOUND_EMAIL_FILES } from './inbound-email-multipart';

const { EmailFacadeService: RealEmailFacadeService } = jest.requireActual<{
    EmailFacadeService: new (...args: unknown[]) => EmailFacadeService;
}>('../../../../packages/agent/src/facades/email.facade');
const { MailgunPlugin } = jest.requireActual<{ MailgunPlugin: new () => object }>(
    '../../../../packages/plugins/mailgun/src/mailgun-plugin',
);

const SIGNING_KEY = 'signing-key-of-a-test';
const LIMIT_BYTES = 200_000;

interface SentFile {
    readonly name: string;
    readonly type: string;
    readonly content: Buffer;
}

const invoice: SentFile = {
    name: 'Rechnung Müller.pdf',
    type: 'application/pdf',
    content: Buffer.from('%PDF-1.7 invoice'),
};
const photo: SentFile = {
    name: 'photo.png',
    type: 'image/png',
    content: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]),
};
const film: SentFile = {
    name: 'film.mp4',
    type: 'video/mp4',
    content: Buffer.alloc(LIMIT_BYTES * 2, 1),
};

describe('an inbound mail with files, posted as a multipart form', () => {
    let app: INestApplication;
    const dispatcher = { dispatch: jest.fn() };
    const originalLimit = process.env.INBOUND_EMAIL_BODY_LIMIT;

    beforeEach(async () => {
        process.env.INBOUND_EMAIL_BODY_LIMIT = String(LIMIT_BYTES);
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        dispatcher.dispatch.mockReset().mockResolvedValue({ handled: true });
        const registry = {
            getByCapability: () => [{ plugin: new MailgunPlugin(), state: 'loaded' }],
        };
        const settings = { getSettings: async () => ({ webhookSigningKey: SIGNING_KEY }) };
        const addresses = {
            findByAddress: async () => ({ id: 'addr-1', userId: 'owner-1', pluginId: 'mailgun' }),
        };
        const facade = new RealEmailFacadeService(registry, settings, undefined, addresses);
        const moduleRef = await Test.createTestingModule({
            imports: [MultipartNamesModule],
            controllers: [EmailController],
            providers: [
                { provide: EmailService, useValue: {} },
                { provide: EmailFacadeService, useValue: facade },
                { provide: 'AGENT_INBOUND_EMAIL_DISPATCHER', useValue: dispatcher },
                { provide: APP_FILTER, useClass: FacadeExceptionFilter },
            ],
        })
            .overrideGuard(AuthSessionGuard)
            .useValue({ canActivate: () => true })
            .compile();
        app = moduleRef.createNestApplication({ logger: false, rawBody: true });
        await app.init();
    });

    afterEach(async () => {
        await app.close();
        jest.restoreAllMocks();
        if (originalLimit === undefined) delete process.env.INBOUND_EMAIL_BODY_LIMIT;
        else process.env.INBOUND_EMAIL_BODY_LIMIT = originalLimit;
    });

    function mailFields(signingKey: string): Record<string, string> {
        const timestamp = String(Math.floor(Date.now() / 1000));
        const token = randomUUID();
        const signature = createHmac('sha256', signingKey).update(`${timestamp}${token}`);
        return {
            sender: 'customer@example.com',
            recipient: 'agent@mg.example.com',
            subject: 'Invoice',
            'body-plain': 'Please find the files attached.',
            timestamp,
            token,
            signature: signature.digest('hex'),
        };
    }

    async function deliver(files: SentFile[], signingKey = SIGNING_KEY): Promise<request.Response> {
        const call = request(app.getHttpServer()).post('/api/email/inbound/mailgun');
        for (const [name, value] of Object.entries(mailFields(signingKey))) call.field(name, value);
        files.forEach((file, index) => {
            call.attach(`attachment-${index + 1}`, file.content, {
                filename: file.name,
                contentType: file.type,
            });
        });
        return call;
    }

    function received() {
        return dispatcher.dispatch.mock.calls[0][0];
    }

    it('arrives with its text and both files', async () => {
        const response = await deliver([invoice, photo]);

        expect(response.status).toBe(202);
        expect(received()).toMatchObject({
            recipient: { emailAddressId: 'addr-1', userId: 'owner-1' },
            from: 'customer@example.com',
            subject: 'Invoice',
            bodyText: 'Please find the files attached.',
            attachments: [
                {
                    filename: invoice.name,
                    mimeType: invoice.type,
                    content: invoice.content.toString('base64'),
                },
                {
                    filename: photo.name,
                    mimeType: photo.type,
                    content: photo.content.toString('base64'),
                },
            ],
        });
    });

    it('arrives as a form without a file', async () => {
        const response = await deliver([]);

        expect(response.status).toBe(202);
        expect(received()).toMatchObject({ subject: 'Invoice', attachments: [] });
    });

    it('still arrives when the provider sends it urlencoded', async () => {
        const response = await request(app.getHttpServer())
            .post('/api/email/inbound/mailgun')
            .type('form')
            .send(mailFields(SIGNING_KEY));

        expect(response.status).toBe(202);
        expect(received()).toMatchObject({ subject: 'Invoice', attachments: [] });
    });

    it('is refused when it is signed with another key', async () => {
        const response = await deliver([invoice], 'another-key');

        expect(response.status).toBe(401);
        expect(dispatcher.dispatch).not.toHaveBeenCalled();
    });

    it('keeps the text and the other files when one file is too large, and names that one', async () => {
        const response = await deliver([invoice, film, photo]);

        expect(response.status).toBe(202);
        const { bodyText, attachments } = received();
        expect(bodyText).toBe('Please find the files attached.');
        expect(attachments.map((file: { filename: string }) => file.filename)).toEqual([
            invoice.name,
            film.name,
            photo.name,
        ]);
        expect(attachments[1]).toMatchObject({
            content: '',
            leftOut: { size: film.content.length, reason: 'over the per-message size limit' },
        });
        expect(attachments[2].content).toBe(photo.content.toString('base64'));
    });

    it('names the files over the count without their content', async () => {
        const files = Array.from({ length: MAX_INBOUND_EMAIL_FILES + 1 }, () => invoice);

        const response = await deliver(files);

        expect(response.status).toBe(202);
        const { attachments } = received();
        expect(attachments[MAX_INBOUND_EMAIL_FILES - 1].leftOut).toBeUndefined();
        expect(attachments[MAX_INBOUND_EMAIL_FILES]).toMatchObject({
            content: '',
            leftOut: { reason: `over the ${MAX_INBOUND_EMAIL_FILES}-attachment limit` },
        });
    });

    it('is refused when its text alone is over the limit', async () => {
        const response = await request(app.getHttpServer())
            .post('/api/email/inbound/mailgun')
            .field({ ...mailFields(SIGNING_KEY), 'body-html': 'x'.repeat(LIMIT_BYTES + 1_000) });

        expect(response.status).toBe(413);
        expect(dispatcher.dispatch).not.toHaveBeenCalled();
    });
});
