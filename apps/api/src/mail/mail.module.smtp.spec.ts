import { createServer, type AddressInfo, type Server } from 'node:net';
import { Test, type TestingModule } from '@nestjs/testing';
import { UserCreatedEvent } from '../events';
import { MailModule } from './mail.module';
import { MailService } from './mail.service';

interface ReceivedMail {
    recipients: string[];
    data: string;
}

const END_OF_DATA = '\r\n.\r\n';

/** The smallest SMTP server a client can deliver to: it keeps each mail and answers every command with success. */
function createSmtpSink(received: ReceivedMail[]): Server {
    return createServer((socket) => {
        let buffered = '';
        let readingData = false;
        let recipients: string[] = [];

        const answer = (line: string): void => {
            const command = line.toUpperCase();
            if (command.startsWith('RCPT TO:')) {
                recipients.push(line.slice('RCPT TO:'.length).replace(/[<>]/g, ''));
            }
            if (command === 'DATA') {
                readingData = true;
                socket.write('354 go ahead\r\n');
                return;
            }
            if (command === 'QUIT') {
                socket.end('221 bye\r\n');
                return;
            }
            socket.write('250 ok\r\n');
        };

        socket.setEncoding('utf8');
        socket.write('220 sink\r\n');
        socket.on('data', (chunk: string) => {
            buffered += chunk;
            for (;;) {
                const terminator = readingData ? END_OF_DATA : '\r\n';
                const end = buffered.indexOf(terminator);
                if (end === -1) return;
                const part = buffered.slice(0, end);
                buffered = buffered.slice(end + terminator.length);
                if (!readingData) {
                    answer(part);
                    continue;
                }
                received.push({ recipients, data: part });
                recipients = [];
                readingData = false;
                socket.write('250 stored\r\n');
            }
        });
    });
}

function decodeQuotedPrintable(text: string): string {
    const joined = text.replace(/=\r\n/g, '');
    const bytes = joined.replace(/=([0-9A-F]{2})/g, (_match, hex: string) =>
        String.fromCharCode(parseInt(hex, 16)),
    );
    return Buffer.from(bytes, 'latin1').toString('utf8');
}

describe('MailModule over SMTP (no mocks)', () => {
    const originalEnv = process.env;
    const received: ReceivedMail[] = [];
    let sink: Server;
    let moduleRef: TestingModule;

    beforeAll(async () => {
        sink = createSmtpSink(received);
        await new Promise<void>((resolve) => sink.listen(0, '127.0.0.1', resolve));

        process.env = {
            ...originalEnv,
            MAILER_PROVIDER: 'smtp',
            SMTP_HOST: '127.0.0.1',
            SMTP_PORT: String((sink.address() as AddressInfo).port),
            SMTP_IGNORE_TLS: 'true',
            EMAIL_FROM: 'Ever Works <sender@example.com>',
        };
        delete process.env.SMTP_USER;
        delete process.env.SMTP_PASSWORD;
        delete process.env.RESEND_APIKEY;

        moduleRef = await Test.createTestingModule({ imports: [MailModule] }).compile();
        moduleRef.useLogger(false);
    });

    afterAll(async () => {
        await moduleRef?.close();
        await new Promise((resolve) => sink.close(resolve));
        process.env = originalEnv;
    });

    it('renders the signup mail and delivers it to the SMTP server', async () => {
        const user = { id: 'user-1', username: 'Ada', email: 'ada@example.com' };
        const confirmationUrl = 'https://app.example.com/confirm?token=abc123';

        await moduleRef
            .get(MailService)
            .sendSignupConfirmation(
                new UserCreatedEvent(user as UserCreatedEvent['user'], 'abc123', confirmationUrl),
            );

        expect(received).toHaveLength(1);
        expect(received[0].recipients).toEqual(['ada@example.com']);
        expect(received[0].data).toContain('From: Ever Works <sender@example.com>');
        expect(received[0].data).toMatch(/^Subject: Confirm your .+ account/m);

        const html = decodeQuotedPrintable(received[0].data);
        expect(html).toContain('Ada');
        expect(html).toContain('confirm?token');
        expect(html).toContain('abc123');
        expect(html).toContain('</html>');
        expect(html).not.toContain('{{');
    });
});
