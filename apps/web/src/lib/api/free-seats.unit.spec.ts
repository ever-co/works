import { beforeEach, describe, expect, it, vi } from 'vitest';

const currentPlan = vi.fn();
const seats = vi.fn();
vi.mock('./credits', () => ({ subscriptionsAPI: { currentPlan: () => currentPlan() } }));
vi.mock('./billing', () => ({ billingAPI: { seats: () => seats() } }));

import { getFreeSeats } from './free-seats';

beforeEach(() => {
    currentPlan.mockResolvedValue({ enabled: true });
    seats.mockResolvedValue({ available: 3 });
});

describe('getFreeSeats', () => {
    it.each([3, 0])('gives the %i seats the API counted', async (available) => {
        seats.mockResolvedValue({ available });
        expect(await getFreeSeats()).toBe(available);
    });

    it('gives no number on a plan without a limit', async () => {
        seats.mockResolvedValue({ available: null });
        expect(await getFreeSeats()).toBeNull();
    });

    it('gives no number where no plans are sold: the API counts there, and refuses nobody', async () => {
        currentPlan.mockResolvedValue({ enabled: false });
        seats.mockResolvedValue({ available: 0 });
        expect(await getFreeSeats()).toBeNull();
    });

    it('gives no number when one of the two questions fails', async () => {
        seats.mockRejectedValueOnce(new Error('unreachable'));
        expect(await getFreeSeats()).toBeNull();
        currentPlan.mockRejectedValueOnce(new Error('unreachable'));
        expect(await getFreeSeats()).toBeNull();
    });
});
