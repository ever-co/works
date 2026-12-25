import { typeOfUpload } from './type-of-upload';

describe('typeOfUpload', () => {
    it.each([
        ['notes.md', '', 'text/markdown'],
        ['notes.md', 'application/octet-stream', 'text/markdown'],
        ['prices.csv', 'application/vnd.ms-excel', 'text/csv'],
        ['Plan.PDF', 'Application/PDF', 'application/pdf'],
        ['page.html', 'text/html; charset=utf-8', 'text/html'],
        ['setup.exe', undefined, ''],
        ['no ending', 'text/plain', 'text/plain'],
    ])('%s declared as %s is %s', (name, declared, expected) => {
        expect(typeOfUpload(name, declared)).toBe(expected);
    });
});
