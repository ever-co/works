import { validateHeaderValue } from 'node:http';
import { contentDisposition } from './content-disposition';

function fullName(header: string): string {
    const encoded = header.split("filename*=UTF-8''")[1];
    return decodeURIComponent(encoded);
}

describe('contentDisposition', () => {
    it('leaves the header of a plain name as it was', () => {
        expect(contentDisposition('inline', 'plan (1).pdf')).toBe(
            'inline; filename="plan (1).pdf"',
        );
        expect(contentDisposition('attachment', 'evil".txt')).toBe(
            'attachment; filename="evil_.txt"',
        );
        expect(contentDisposition('attachment', 'evil\\')).toBe('attachment; filename="evil_"');
    });

    it('sends a name beyond ASCII in full, with a readable fallback', () => {
        expect(contentDisposition('attachment', 'grüner Garten.png')).toBe(
            `attachment; filename="gr_ner Garten.png"; filename*=UTF-8''gr%C3%BCner%20Garten.png`,
        );
    });

    it.each([
        'план сада.png',
        'مخطط الحديقة.png',
        '庭の計画.png',
        '🌱 garden 👩‍🌾.png',
        "l'été (*).png",
    ])('gives a header Node accepts for %s', (name) => {
        const header = contentDisposition('inline', name);
        expect(() => validateHeaderValue('Content-Disposition', header)).not.toThrow();
        expect(fullName(header)).toBe(name);
        expect(header).toMatch(/^inline; filename="[ -~]+"; filename\*=UTF-8''[A-Za-z0-9%._~!-]+$/);
    });

    it('cannot be ended early by the name', () => {
        const header = contentDisposition('inline', 'ü"; filename="evil.html\r\nX-Evil: 1');
        expect(header).toBe(
            'inline; filename="__; filename=_evil.html__X-Evil: 1"; ' +
                "filename*=UTF-8''%C3%BC_%3B%20filename%3D_evil.html__X-Evil%3A%201",
        );
    });

    it('does not pass on a character that disguises the name', () => {
        expect(contentDisposition('attachment', 'photo\u202egnp.exe')).toBe(
            'attachment; filename="photo_gnp.exe"',
        );
    });

    it('survives a name cut in the middle of an emoji', () => {
        const header = contentDisposition('attachment', '🌱'.slice(0, 1));
        expect(() => validateHeaderValue('Content-Disposition', header)).not.toThrow();
    });

    it('shortens a name no file system could take', () => {
        expect(fullName(contentDisposition('inline', '庭'.repeat(512)))).toHaveLength(255);
    });
});
