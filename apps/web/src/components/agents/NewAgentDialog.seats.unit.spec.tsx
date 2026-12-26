import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import en from '../../../messages/en.json';
import pl from '../../../messages/pl.json';

vi.mock('next/navigation', () => ({ useSearchParams: () => ({ get: () => null }) }));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
    Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/lib/api/agent-templates', () => ({ listAstTemplates: vi.fn(async () => []) }));
vi.mock('@/app/actions/agents', () => ({ updateAgentAction: vi.fn() }));
vi.mock('@/app/actions/dashboard/teams', () => ({ addTeamMemberAction: vi.fn() }));

import { NewAgentDialog } from './NewAgentDialog';

function renderForm(freeSeats: number | null | undefined, locale: 'en' | 'pl' = 'en') {
    const messages = { en, pl }[locale];
    render(
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
            <NewAgentDialog createAgent={vi.fn()} freeSeats={freeSeats} />
        </NextIntlClientProvider>,
    );
    return messages.dashboard.agentsPage.newDialog;
}

function openDetails(words: { next: string }) {
    fireEvent.click(screen.getByRole('button', { name: words.next }));
}

afterEach(cleanup);

describe('NewAgentDialog, seats of the plan', () => {
    it('says at the name how many seats are free', () => {
        openDetails(renderForm(1));
        const hint = screen.getByText('1 free seat on your plan. This Agent will take one.');
        const name = screen.getByPlaceholderText(en.dashboard.agentsPage.newDialog.namePlaceholder);
        expect(name.getAttribute('aria-describedby')).toBe(hint.id);
        expect(name.nextElementSibling).toBe(hint);
    });

    it('uses the plural forms of the language', () => {
        openDetails(renderForm(5, 'pl'));
        expect(screen.getByText(/^5 wolnych miejsc w Twoim planie\./)).toBeTruthy();
    });

    it('says before the first step that no seat is free, and leaves the form usable', () => {
        const words = renderForm(0);
        const notice = screen.getByTestId('new-agent-no-free-seats');
        expect(notice.textContent).toMatch(/^Every seat on your plan is in use\./);
        const billing = screen.getByRole('link', { name: 'Billing' });
        expect(billing.getAttribute('href')).toBe('/settings/billing');

        openDetails(words);
        expect(screen.getByTestId('new-agent-no-free-seats')).toBeTruthy();
        fireEvent.change(screen.getByPlaceholderText(words.namePlaceholder), {
            target: { value: 'Editor' },
        });
        const create = screen.getByRole<HTMLButtonElement>('button', { name: words.create });
        expect(create.disabled).toBe(false);
    });

    it.each([null, undefined])('says nothing about seats without a number (%s)', (freeSeats) => {
        openDetails(renderForm(freeSeats));
        expect(screen.queryByText(/seat/i)).toBeNull();
    });
});
