import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import { WORK_SI_MODEL } from '@ever-works/contracts';
import messages from '../../../../../messages/en.json';
import { WorkSiProvisioning } from './WorkSiProvisioning';

const actions = vi.hoisted(() => ({
    getWorkSi: vi.fn(),
    previewWorkSi: vi.fn(),
    publishWorkSi: vi.fn(),
    revokeWorkSi: vi.fn(),
}));
vi.mock('@/app/actions/dashboard/work-si', () => actions);
vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));
vi.mock('./WorkSiReports', () => ({ WorkSiReports: () => null }));
vi.mock('./WorkSiTrainingReview', () => ({ WorkSiTrainingReview: () => null }));

it('explains inference, portability and training before the profile choice', async () => {
    const labels = messages.dashboard.workDetail.settings.workSi;
    actions.getWorkSi.mockResolvedValue({
        model: WORK_SI_MODEL,
        revision: 1,
        origin: 'https://directory.example.com',
        requestLimit: 10,
        profiles: [
            { id: 'one', label: 'First profile' },
            { id: 'two', label: 'Second profile' },
        ],
    });
    actions.previewWorkSi.mockResolvedValue({
        digest: 'candidate',
        sources: [{ slug: 'clock', title: 'Clock', description: 'Tracks time' }],
    });
    render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <WorkSiProvisioning workId="demo" onRefresh={vi.fn()} />
        </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: labels.manage }));
    fireEvent.click(await screen.findByRole('button', { name: labels.review }));
    const profiles = await screen.findByRole('combobox', { name: labels.profile });
    const notice = screen.getByText(labels.profileScope);
    expect(notice).toBeVisible();
    expect(notice).toAppearBefore(profiles);
    expect(profiles).toHaveAccessibleDescription(labels.profileScope);
    fireEvent.change(profiles, { target: { value: 'two' } });
    expect(profiles).toHaveValue('two');
    expect(profiles).toHaveAccessibleDescription(labels.profileScope);
    expect(actions.publishWorkSi).not.toHaveBeenCalled();
    expect(actions.revokeWorkSi).not.toHaveBeenCalled();
});
