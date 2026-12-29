import { NextIntlClientProvider } from 'next-intl';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { KbInheritanceSettings } from '@ever-works/contracts';
import { localeMessages } from '@/lib/__tests__/locale-messages';

const { save, refresh } = vi.hoisted(() => ({ save: vi.fn(), refresh: vi.fn() }));

vi.mock('@/app/actions/works/kb-inheritance', () => ({ updateKbInheritanceAction: save }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh }) }));

import { KbCompanyDocumentsSettings } from './KbCompanyDocumentsSettings';

const modes = { legal: 'inherit', style: 'inherit', seo: 'inherit' } as const;
const SETTINGS: KbInheritanceSettings = {
    modes,
    companyDocuments: { legal: 1, style: 0, seo: 2 },
};

function show(settings: KbInheritanceSettings | null, mayEdit = true) {
    return render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <KbCompanyDocumentsSettings workId="w1" settings={settings} mayEdit={mayEdit} />
        </NextIntlClientProvider>,
    );
}

const part = (documentClass: string) =>
    within(screen.getByTestId(`kb-company-documents-${documentClass}`));

function chooseForLegal(option: string) {
    fireEvent.click(part('legal').getByRole('button'));
    fireEvent.click(screen.getByRole('option', { name: option }));
}

describe('KbCompanyDocumentsSettings', () => {
    beforeEach(() => vi.clearAllMocks());

    it('says for each type how many documents there are and what the choice does', () => {
        show(SETTINGS);
        expect(part('legal').getByText('1 company document')).toBeTruthy();
        expect(part('style').getByText('No company documents')).toBeTruthy();
        expect(part('legal').getByText(/The AI reads the company's documents/)).toBeTruthy();
        expect(part('seo').getByText(/not given them automatically/)).toBeTruthy();
    });

    it('saves a choice, explains it and loads the tree again', async () => {
        save.mockResolvedValue({ ok: true, modes: { ...modes, legal: 'override' } });
        show(SETTINGS);
        chooseForLegal("Only this Work's documents");

        expect(await screen.findByText('Saved')).toBeTruthy();
        expect(save).toHaveBeenCalledWith({
            workId: 'w1',
            documentClass: 'legal',
            mode: 'override',
        });
        expect(part('legal').getByText(/reads only this Work's documents/)).toBeTruthy();
        expect(refresh).toHaveBeenCalled();
    });

    it('goes back to the old choice when it was not saved', async () => {
        save.mockResolvedValue({ ok: false, problem: 'errorForbidden' });
        show(SETTINGS);
        chooseForLegal('Use none');

        expect((await screen.findByRole('alert')).textContent).toContain('no longer edit');
        expect(part('legal').getByRole('button').textContent).toContain('Use company documents');
        expect(refresh).not.toHaveBeenCalled();
    });

    it('keeps the page and the old choice when the connection is lost', async () => {
        save.mockRejectedValue(new TypeError('Failed to fetch'));
        show(SETTINGS);
        chooseForLegal('Use none');

        expect((await screen.findByRole('alert')).textContent).toMatch(/try again/i);
        expect(part('legal').getByRole('button').textContent).toContain('Use company documents');
        expect(refresh).not.toHaveBeenCalled();
    });

    it('shows the choice without a control to people who may not edit', () => {
        show(SETTINGS, false);
        expect(part('legal').getByText('Use company documents')).toBeTruthy();
        expect(screen.queryByRole('button')).toBeNull();
        expect(screen.getByText(/Only people who can edit this Work/)).toBeTruthy();
    });

    it('is not there without an organization, and says when it could not load', () => {
        const { container } = show({ modes, companyDocuments: null });
        expect(container.textContent).toBe('');

        show(null);
        expect(screen.getByRole('alert').textContent).toContain('could not be loaded');
    });
});
