import { describe, expect, it } from 'vitest';
import { UnreadableNumber } from '@/lib/utils/unreadable-number';
import { parseItemDisplayOrder } from './item-display-order.shared';

describe('parseItemDisplayOrder — UpdateItemDto.order is @IsInt() @Min(0)', () => {
    it('reads an empty field as "leave the order alone"', () => {
        expect(parseItemDisplayOrder(null)).toEqual({ ok: true, value: undefined });
    });

    it.each([0, 7, 1200])('accepts %s', (value) => {
        expect(parseItemDisplayOrder(value)).toEqual({ ok: true, value });
    });

    it.each([-1, 1.5, -0.5, Infinity])('refuses %s', (value) => {
        expect(parseItemDisplayOrder(value)).toEqual({ ok: false });
    });

    it('refuses a text that is no whole number', () => {
        expect(parseItemDisplayOrder(new UnreadableNumber('abc'))).toEqual({ ok: false });
    });
});
