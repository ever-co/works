import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
    cameBackWithoutSession,
    clearGuestStartMark,
    handoffOf,
    markGuestStart,
} from './guest-start-mark';

beforeEach(() => {
    vi.useFakeTimers();
    clearGuestStartMark();
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

it('tells arrivals apart by their correlation id, and by the prompt without one', () => {
    expect(handoffOf('#prompt=a%20site&corrId=one')).toBe('one');
    expect(handoffOf('#prompt=a%20site')).toBe('a site');
    expect(handoffOf('')).toBe('');
});

it('recognises the page that comes back by itself', () => {
    markGuestStart('one');
    vi.advanceTimersByTime(2_000);

    expect(cameBackWithoutSession('one')).toBe(true);
});

it('lets another arrival, a later visit and a cleared mark start again', () => {
    markGuestStart('one');

    expect(cameBackWithoutSession('two')).toBe(false);

    vi.advanceTimersByTime(60_000);
    expect(cameBackWithoutSession('one')).toBe(false);

    markGuestStart('one');
    clearGuestStartMark();
    expect(cameBackWithoutSession('one')).toBe(false);
});

it('still recognises it where the browser refuses the storage', () => {
    const refuse = () => {
        throw new DOMException('denied', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(refuse);

    markGuestStart('one');
    expect(cameBackWithoutSession('one')).toBe(true);

    clearGuestStartMark();
    expect(cameBackWithoutSession('one')).toBe(false);
});

it('ignores a stored value it cannot read', () => {
    sessionStorage.setItem('ew_guest_start_waiting', '1');

    expect(cameBackWithoutSession('')).toBe(false);
});
