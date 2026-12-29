import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { KbDocumentDto } from '@ever-works/contracts';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
}));

const updateActionMock = vi.fn();
vi.mock('@/app/actions/works/kb-document', () => ({
    updateKbDocumentAction: (...args: unknown[]) => updateActionMock(...args),
}));
vi.mock('@/components/knowledge/DocumentShelfControls', () => ({
    DocumentShelfControls: () => null,
}));

import { KbDocumentHeader } from './KbDocumentHeader';

const DOCUMENT = {
    id: 'doc-1',
    path: 'brand/voice.md',
    title: 'Brand voice',
    class: 'brand',
    status: 'active',
    locked: false,
    lockMode: null,
    language: 'en',
} as KbDocumentDto;

function titleInput(): HTMLInputElement {
    return screen.getByTestId('kb-workbench-document-title') as HTMLInputElement;
}

async function rename(title: string) {
    fireEvent.change(titleInput(), { target: { value: title } });
    await act(async () => {
        fireEvent.blur(titleInput());
    });
}

describe('KbDocumentHeader', () => {
    beforeEach(() => {
        updateActionMock.mockReset();
    });

    it('keeps a refused title in the field and saves it on "Try again"', async () => {
        updateActionMock
            .mockResolvedValueOnce({ success: false, error: 'x', problem: 'locked' })
            .mockResolvedValueOnce({ success: true, data: { ...DOCUMENT, title: 'Our voice' } });
        render(<KbDocumentHeader workId="work-1" document={DOCUMENT} />);

        await rename('Our voice');
        expect(titleInput().value).toBe('Our voice');
        expect(screen.getByTestId('kb-workbench-header-error').textContent).toBe('locked');

        await act(async () => {
            fireEvent.click(screen.getByTestId('kb-workbench-header-retry'));
        });
        expect(updateActionMock).toHaveBeenLastCalledWith({
            workId: 'work-1',
            docId: 'doc-1',
            body: { title: 'Our voice' },
        });
        expect(screen.queryByTestId('kb-workbench-header-error')).toBeNull();
    });

    it('keeps the title when the connection is lost', async () => {
        updateActionMock.mockRejectedValueOnce(new Error('Failed to fetch'));
        render(<KbDocumentHeader workId="work-1" document={DOCUMENT} />);

        await rename('Our voice');

        expect(titleInput().value).toBe('Our voice');
        expect(screen.getByTestId('kb-workbench-header-error').textContent).not.toBe('');
    });

    it('takes the notice away when an emptied title goes back to the saved one', async () => {
        updateActionMock.mockResolvedValueOnce({ success: false, problem: 'locked' });
        render(<KbDocumentHeader workId="work-1" document={DOCUMENT} />);
        await rename('Our voice');

        await rename('');

        expect(titleInput().value).toBe('Brand voice');
        expect(screen.queryByTestId('kb-workbench-header-error')).toBeNull();
    });
});
