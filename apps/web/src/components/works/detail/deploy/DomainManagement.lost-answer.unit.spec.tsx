import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Work } from '@/lib/api';

const actions = vi.hoisted(() => ({
    getDomains: vi.fn(),
    addDomain: vi.fn(),
    removeDomain: vi.fn(),
    verifyDomain: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('@/app/actions/dashboard/deploy', () => actions);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ refresh: vi.fn() }),
}));
// One stable function, so the list is not read again on every render.
const translate = (key: string) => key;
vi.mock('next-intl', () => ({ useTranslations: () => translate }));
vi.mock('@/components/anonymous/AccountRequiredNote', () => ({ AccountRequiredNote: () => null }));

import { DomainManagement } from './DomainManagement';

const WORK = { id: 'work-1', deployProvider: 'k8s' } as Work;

describe('DomainManagement: no answer', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        actions.getDomains.mockResolvedValue({ success: true, domains: [] });
    });
    afterEach(cleanup);

    it('keeps the domain that was typed', async () => {
        actions.addDomain.mockRejectedValue(new TypeError('Failed to fetch'));
        render(<DomainManagement work={WORK} />);
        await screen.findByText('noDomains');

        const field = screen.getByPlaceholderText('placeholder');
        fireEvent.change(field, { target: { value: 'shop.example.com' } });
        fireEvent.click(screen.getByRole('button', { name: 'addButton' }));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('noAnswerToChange'));
        expect(screen.getByPlaceholderText('placeholder')).toHaveValue('shop.example.com');
    });
});
