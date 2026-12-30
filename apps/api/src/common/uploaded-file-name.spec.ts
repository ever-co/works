import { readUploadedFileName } from './uploaded-file-name';

/** What the upload library makes of a name a browser sends: one character per UTF-8 byte. */
function asReceived(name: string): string {
    return Buffer.from(name, 'utf8').toString('latin1');
}

describe('readUploadedFileName', () => {
    it.each([
        'plan.png',
        'план сада.png',
        'grüner Garten.png',
        'مخطط الحديقة.png',
        '庭の計画.png',
        '🌱 garden 👩‍🌾.png',
        // The same letters as separate accents, the way some systems store them.
        'gru\u0308ner Garten.png',
        // The narrow space in the names of screenshots.
        'Screenshot 3.15.12\u202fPM.png',
        // Persian needs the invisible joiner, Hebrew names may carry a direction mark.
        'می\u200cخواهم.pdf',
        'תוכנית\u200f.pdf',
        // A name that looks broken and is not: decoded once, never twice.
        'grÃ¼n.png',
    ])('reads %s', (name) => {
        expect(readUploadedFileName(asReceived(name))).toBe(name);
    });

    it('keeps a name that already arrived decoded', () => {
        expect(readUploadedFileName('план сада.png')).toBe('план сада.png');
        expect(readUploadedFileName('grüner 庭.png')).toBe('grüner 庭.png');
    });

    it('keeps the name of a client that writes Latin-1', () => {
        expect(readUploadedFileName('grüner Garten.png')).toBe('grüner Garten.png');
        expect(readUploadedFileName('résumé.pdf')).toBe('résumé.pdf');
    });

    it.each(['\u202a', '\u202d', '\u202e', '\u2028', '\u2029', '\u2066', '\u2069'])(
        'replaces the disguising character %j, decoded or not',
        (character) => {
            const name = `photo${character}gnp.exe`;
            expect(readUploadedFileName(asReceived(name))).toBe('photo_gnp.exe');
            expect(readUploadedFileName(name)).toBe('photo_gnp.exe');
        },
    );

    it('never builds a parent folder out of what a removed character separated', () => {
        expect(readUploadedFileName(asReceived('.\u202e.'))).toBe('._.');
    });

    it('leaves the ASCII characters of a name alone, whatever stands around them', () => {
        const isAscii = (character: string) => character.charCodeAt(0) < 0x80;
        const ascii = (name: string) => Array.from(name).filter(isAscii).join('');
        // Longer spellings of "/" and "." that a lenient decoder would accept.
        const overlong = '\u00c0\u00af\u00c0\u00ae.png';
        expect(readUploadedFileName(overlong)).toBe(overlong);
        for (const name of ['план.tar.gz', 'a"b\u0000ü.svg', '庭..png', 'ｅｖｉｌ／x.html']) {
            expect(ascii(readUploadedFileName(asReceived(name)))).toBe(ascii(name));
        }
    });

    it('gives a long name back in its real length', () => {
        const name = `${'庭'.repeat(251)}.png`;
        expect(asReceived(name).length).toBe(757);
        expect(readUploadedFileName(asReceived(name))).toHaveLength(255);
    });
});
