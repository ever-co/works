import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { WORK_SI_MODEL } from '@ever-works/contracts';
import { WorkSiProvisioning } from './WorkSiProvisioning';

const actions = vi.hoisted(() => ({
    getWorkSi: vi.fn(),
    previewWorkSi: vi.fn(),
    publishWorkSi: vi.fn(),
    revokeWorkSi: vi.fn(),
}));
vi.mock('@/app/actions/dashboard/work-si', () => actions);
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/ui/button', () => ({
    Button: ({ loading, ...props }: Record<string, unknown>) => (
        <button {...props} aria-busy={Boolean(loading)} />
    ),
}));
vi.mock('./WorkSiReports', () => ({ WorkSiReports: () => null }));
vi.mock('./WorkSiTrainingReview', () => ({ WorkSiTrainingReview: () => null }));

it('keeps the approved profile selected and requires an explicit alternative when unavailable', async () => {
    actions.getWorkSi.mockResolvedValue({
        model: WORK_SI_MODEL,
        revision: 4,
        profiles: [
            { id: 'alternative', label: 'Alternative' },
            { id: 'draft', label: 'Draft', unavailable: 'unsupported' },
            { id: 'original', label: 'Original', unavailable: 'unconfigured' },
        ],
        release: { id: 'old', profile: 'original', sourceCount: 1, remaining: 3 },
    });
    actions.previewWorkSi.mockResolvedValue({
        digest: 'candidate',
        sources: [{ slug: 'clock', title: 'Clock', description: 'Tracks time' }],
    });
    actions.publishWorkSi.mockResolvedValue({ status: 'pending' });
    render(<WorkSiProvisioning workId="demo" onRefresh={vi.fn()} />);
    fireEvent.click(screen.getByText('manage'));
    fireEvent.click(await screen.findByText('review'));
    const profiles = await screen.findByRole('combobox');
    expect(profiles).toHaveValue('original');
    expect(screen.getByRole('option', { name: /Original.*notConfigured/ })).toBeDisabled();
    expect(screen.getByRole('option', { name: /Draft.*unsupported/ })).toBeDisabled();
    fireEvent.click(screen.getByText('all'));
    expect(screen.getByText('activate')).toBeDisabled();
    expect(screen.getByText('reload')).toBeVisible();
    expect(actions.publishWorkSi).not.toHaveBeenCalled();
    fireEvent.change(profiles, { target: { value: 'alternative' } });
    expect(screen.getByText('activate')).toBeEnabled();
    fireEvent.click(screen.getByText('activate'));
    await waitFor(() =>
        expect(actions.publishWorkSi).toHaveBeenCalledWith('demo', {
            profile: 'alternative',
            slugs: ['clock'],
            revision: 4,
            digest: 'candidate',
        }),
    );
    expect(await screen.findByText('pending')).toBeVisible();
});
