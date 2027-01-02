import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { SendConversationMessageDto } from './dto/conversation.dto';

const UPLOAD_ID = 'a'.repeat(64);

function messageWith(attachment: Record<string, unknown>) {
    const body = { body: 'the plan', attachments: [attachment] };
    return plainToInstance(SendConversationMessageDto, body);
}

/** The errors for one attachment, under the rules of the API's global pipe. */
function errorsFor(attachment: Record<string, unknown>) {
    return validateSync(messageWith(attachment), {
        whitelist: true,
        forbidNonWhitelisted: true,
    });
}

describe('SendConversationMessageDto attachments', () => {
    it('takes the id alone, as clients without the name send it', () => {
        expect(errorsFor({ uploadId: UPLOAD_ID })).toHaveLength(0);
    });

    it('takes an empty name, which the message list replaces with the name of the upload', () => {
        expect(errorsFor({ uploadId: UPLOAD_ID, filename: null })).toHaveLength(0);
        expect(errorsFor({ uploadId: UPLOAD_ID, filename: '' })).toHaveLength(0);
    });

    it('takes the name the file was sent under', () => {
        expect(errorsFor({ uploadId: UPLOAD_ID, filename: 'план сада.png' })).toHaveLength(0);
    });

    it('cleans the name as the name of an upload is cleaned', () => {
        const message = messageWith({ uploadId: UPLOAD_ID, filename: 'photo\u202egnp.exe' });
        expect(message.attachments?.[0].filename).toBe('photo_gnp.exe');
    });

    it.each([42, 'x'.repeat(513)])('refuses %s as a name', (filename) => {
        expect(errorsFor({ uploadId: UPLOAD_ID, filename })).toHaveLength(1);
    });
});
