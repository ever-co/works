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
let translate = (key: string) => key;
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

    it('says so when the list itself gets no answer', async () => {
        actions.getDomains.mockRejectedValue(new TypeError('Failed to fetch'));
        render(<DomainManagement work={WORK} />);

        expect(await screen.findByText('noAnswer')).toBeInTheDocument();
        expect(screen.queryByText('loading')).toBeNull();
    });

    it('shows a domain that was added after the list got no answer', async () => {
        const domain = { name: 'shop.example.com', verified: false };
        actions.getDomains.mockRejectedValue(new TypeError('Failed to fetch'));
        actions.addDomain.mockResolvedValue({ success: true, verified: false, domain });
        render(<DomainManagement work={WORK} />);
        await screen.findByText('noAnswer');

        const field = screen.getByPlaceholderText('placeholder');
        fireEvent.change(field, { target: { value: domain.name } });
        fireEvent.click(screen.getByRole('button', { name: 'addButton' }));

        expect(await screen.findByText(domain.name)).toBeInTheDocument();
        expect(screen.getByText('noAnswer')).toBeInTheDocument();
    });

    it('keeps the domains on the screen when reading them again gets no answer', async () => {
        const domain = { name: 'shop.example.com', verified: true };
        actions.getDomains.mockResolvedValueOnce({ success: true, domains: [domain] });
        actions.getDomains.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        const { rerender } = render(<DomainManagement work={WORK} />);
        await screen.findByText(domain.name);

        // A refreshed page hands over its texts again, and the list is read once more.
        translate = (key: string) => key;
        rerender(<DomainManagement work={{ ...WORK }} />);

        expect(await screen.findByText('noAnswer')).toBeInTheDocument();
        expect(screen.getByText(domain.name)).toBeInTheDocument();
    });

    it('keeps the list when a check or a removal gets no answer', async () => {
        const domain = { name: 'shop.example.com', verified: false };
        actions.getDomains.mockResolvedValue({ success: true, domains: [domain] });
        actions.verifyDomain.mockRejectedValue(new TypeError('Failed to fetch'));
        actions.removeDomain.mockRejectedValue(new TypeError('Failed to fetch'));
        render(<DomainManagement work={WORK} />);
        await screen.findByText('shop.example.com');

        fireEvent.click(screen.getByTitle('verifyButton'));
        await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith('noAnswer'));

        const remove = screen.getByTitle('removeButton');
        await waitFor(() => expect(remove).toBeEnabled());
        fireEvent.click(remove);
        await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith('noAnswerToChange'));
        expect(screen.getByText('shop.example.com')).toBeInTheDocument();
    });
});
