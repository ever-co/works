import { describe, expect, it } from 'vitest';
import { typedTextDirection } from './typed-text-direction';

describe('typedTextDirection', () => {
    it('reads a typed path or command from left to right', () => {
        expect(typedTextDirection('/srv/garden')).toBe('ltr');
    });

    it('leaves an empty field to its translated placeholder', () => {
        expect(typedTextDirection('')).toBeUndefined();
    });
});
