import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';

const save = vi.hoisted(() => vi.fn());

vi.mock('next-intl', () => ({
    useLocale: () => 'de',
    useTranslations: () => (key: string, values?: { fields?: string }) =>
        [key, values?.fields].filter(Boolean).join(' '),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('@/app/actions/dashboard/works', () => ({ updateQualityGatesSettings: save }));
vi.mock('../AppChecksAdmissionCard', () => ({ AppChecksAdmissionCard: () => null }));

const CHECK = {
    id: 'unit-tests',
    name: 'Unit tests',
    kind: 'test',
    command: 'pnpm test',
    required: true,
    timeoutSec: 600,
};

vi.mock('./SettingsContext', () => ({
    useSettings: () => ({
        context: { work: { id: 'work-1', kind: 'website', checkDefaults: [CHECK] } },
    }),
}));

import { QualityGatesSettings } from './QualityGatesSettings';

function saveWithTimeout(typed: string) {
    render(<QualityGatesSettings />);
    fireEvent.change(screen.getByTestId('quality-gates-defaults-timeout'), {
        target: { value: typed },
    });
    fireEvent.click(screen.getByTestId('quality-gates-defaults-save'));
}

describe('QualityGatesSettings, the timeout of a default check on a German page', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        save.mockResolvedValue({ success: true });
    });

    it('saves 1.200 seconds as 1200', async () => {
        saveWithTimeout('1.200');

        const checkDefaults = [{ ...CHECK, timeoutSec: 1200 }];
        await waitFor(() => expect(save).toHaveBeenCalledWith('work-1', { checkDefaults }));
    });

    it('saves nothing for 1,5 and asks for a whole number', () => {
        saveWithTimeout('1,5');

        expect(toast.error).toHaveBeenCalledWith('wholeNumbersNeeded timeout');
        expect(save).not.toHaveBeenCalled();
    });
});
