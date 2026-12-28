import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

vi.mock('next-intl', () => ({
    useLocale: () => 'en',
    useTranslations: () => (key: string) => key,
}));
const { read, cancel, toast } = vi.hoisted(() => ({
    read: vi.fn(),
    cancel: vi.fn(),
    toast: { error: vi.fn() },
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/app/actions/fleet/machine', () => ({
    getFleetOperationAction: () => read(),
    cancelFleetOperationAction: () => cancel(),
}));

import { OperationCard } from './OperationCard';

const lost = () => Promise.reject(new TypeError('Failed to fetch'));
const card = () => <OperationCard operationId="op-1" title="Pulling" doneTitle="Pulled" />;

describe('OperationCard after a lost connection', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        read.mockReset();
        cancel.mockReset();
        toast.error.mockReset();
    });
    afterEach(() => vi.useRealTimers());

    it('says that it reconnects and still shows the end of the operation', async () => {
        read.mockImplementationOnce(lost);
        read.mockResolvedValue({ ok: true, data: { state: 'done' } });
        render(card());
        await act(() => vi.advanceTimersByTimeAsync(0));
        expect(screen.getByText('reconnecting')).toBeInTheDocument();

        await act(() => vi.advanceTimersByTimeAsync(2_000));
        expect(screen.getByText('Pulled')).toBeInTheDocument();
        expect(screen.queryByText('reconnecting')).toBeNull();
    });

    it('says when a stop got no answer', async () => {
        read.mockResolvedValue({ ok: true, data: { state: 'running' } });
        cancel.mockImplementation(lost);
        render(card());
        await act(() => vi.advanceTimersByTimeAsync(0));
        fireEvent.click(screen.getByText('stop'));
        await act(() => vi.advanceTimersByTimeAsync(0));

        expect(toast.error).toHaveBeenCalledWith('noAnswer');
    });
});
