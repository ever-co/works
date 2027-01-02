import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';

vi.mock('next/navigation', () => ({ useSearchParams: () => ({ get: () => null }) }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({}) }));
vi.mock('@/lib/api/agent-templates', () => ({ listAstTemplates: vi.fn(async () => []) }));
vi.mock('@/app/actions/agents', () => ({ updateAgentAction: vi.fn() }));
vi.mock('@/app/actions/dashboard/teams', () => ({ addTeamMemberAction: vi.fn() }));

import { NewAgentDialog } from './NewAgentDialog';

/**
 * The parent field and the hint under it took the scope as stored ("idea"),
 * so a German read "Auswählen: idea". Both name it as the Agent cards do.
 */
describe('NewAgentDialog, the name of the chosen scope', () => {
    it('uses the German word on a German page', () => {
        render(
            <NextIntlClientProvider locale="de" messages={localeMessages('de')}>
                <NewAgentDialog
                    createAgent={vi.fn()}
                    ideas={[{ id: 'idea-1', label: 'Rezeptsuche' }]}
                />
            </NextIntlClientProvider>,
        );

        fireEvent.click(screen.getByRole('button', { name: /^Idee/ }));

        expect(screen.getByLabelText('Auswählen: Idee')).toBeInTheDocument();
        expect(screen.getByText(/Treffen Sie oben eine Auswahl/)).toHaveTextContent('(Idee)');
        expect(document.body).not.toHaveTextContent(/\bidea\b/);
    });
});
