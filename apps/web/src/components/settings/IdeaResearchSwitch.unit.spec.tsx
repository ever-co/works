import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

const { toastSuccess, toastError } = vi.hoisted(() => ({
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: toastSuccess, error: toastError } }));

const { updateMock } = vi.hoisted(() => ({ updateMock: vi.fn() }));
vi.mock('@/app/actions/settings/idea-research', () => ({
    updateIdeaResearchAction: updateMock,
}));

import { IdeaResearchSwitch } from './IdeaResearchSwitch';

const theSwitch = () => screen.getByRole('switch', { name: 'label' });
const isOn = () => theSwitch().getAttribute('aria-checked') === 'true';

describe('IdeaResearchSwitch', () => {
    beforeEach(() => vi.clearAllMocks());

    it('saves as soon as it is switched off, and says what stops', async () => {
        updateMock.mockResolvedValue({ isOn: false });
        render(<IdeaResearchSwitch isOn />);
        expect(screen.queryByText('off')).toBeNull();

        fireEvent.click(theSwitch());

        await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('toasts.turnedOff'));
        expect(updateMock).toHaveBeenCalledWith(false);
        expect(isOn()).toBe(false);
        expect(screen.getByText('off')).toBeTruthy();
    });

    it('goes back to what is stored when saving fails', async () => {
        updateMock.mockRejectedValue(new Error(''));
        render(<IdeaResearchSwitch isOn />);

        fireEvent.click(theSwitch());

        await waitFor(() => expect(toastError).toHaveBeenCalledWith('toasts.error'));
        expect(isOn()).toBe(true);
    });

    it('offers no switch while the stored setting is unknown', () => {
        render(<IdeaResearchSwitch isOn={null} />);

        expect(screen.queryByRole('switch')).toBeNull();
        expect(screen.getByRole('alert').textContent).toBe('loadFailed');
    });
});
