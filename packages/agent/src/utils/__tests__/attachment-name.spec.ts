import { attachmentName } from '../attachment-name';

describe('attachmentName', () => {
    it('prefers the name the file was sent with', () => {
        expect(attachmentName(' notes.txt ', 'draft.txt')).toBe('notes.txt');
    });

    it.each([undefined, null, '', '  ', '\u0000'])(
        'takes the name of the upload for %p',
        (sentName) => {
            expect(attachmentName(sentName, 'draft.txt')).toBe('draft.txt');
        },
    );

    it('is null when neither has a name', () => {
        expect(attachmentName(null, undefined)).toBeNull();
    });
});
