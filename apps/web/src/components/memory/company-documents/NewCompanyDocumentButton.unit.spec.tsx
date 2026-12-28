import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { create, push } = vi.hoisted(() => ({ create: vi.fn(), push: vi.fn() }));

vi.mock('next-intl', () => ({
    useTranslations: () => Object.assign((key: string) => key, { has: () => true }),
}));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push }), Link: () => null }));
vi.mock('@/app/actions/company-documents', () => ({ createCompanyDocumentAction: create }));

import { NewCompanyDocumentButton } from './NewCompanyDocumentButton';

async function createWithTitle(title: string) {
    fireEvent.click(screen.getByTestId('new-company-document'));
    const field = await screen.findByTestId('new-company-document-title');
    fireEvent.change(field, { target: { value: title } });
    fireEvent.click(screen.getByTestId('new-company-document-create'));
}

describe('NewCompanyDocumentButton', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        render(<NewCompanyDocumentButton organizationId="org-1" />);
    });
    afterEach(cleanup);

    it('creates the document and opens its editor', async () => {
        create.mockResolvedValue({ ok: true, document: { id: 'doc-9' } });
        await createWithTitle('Privacy policy');
        await waitFor(() => expect(push).toHaveBeenCalledWith('/memory/documents/doc-9'));
        expect(create).toHaveBeenCalledWith({
            organizationId: 'org-1',
            class: 'legal',
            title: 'Privacy policy',
            description: '',
        });
    });

    it('keeps the dialog and what was typed when it is refused', async () => {
        create.mockResolvedValue({ ok: false, problem: 'errorForbidden' });
        await createWithTitle('Privacy policy');
        expect((await screen.findByRole('alert')).textContent).toBe('errorForbidden');
        const field = screen.getByTestId('new-company-document-title') as HTMLInputElement;
        expect(field.value).toBe('Privacy policy');
        expect(push).not.toHaveBeenCalled();
    });
});
