import { expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { KbDocumentDto } from '@ever-works/contracts';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/app/actions/works/kb-document', () => ({
    updateKbDocumentAction: vi.fn(async () => ({ success: true, data: { title: 'Our voice' } })),
}));
vi.mock('@/components/knowledge/DocumentShelfControls', () => ({
    DocumentShelfControls: () => null,
}));

import { takeReaderStateChange } from '@/components/knowledge/reader-state-signal';
import { KbDocumentHeader } from './KbDocumentHeader';

const DOCUMENT = {
    id: 'doc-1',
    path: 'brand/voice.md',
    title: 'Brand voice',
    class: 'brand',
    status: 'active',
    language: 'en',
} as KbDocumentDto;

it('tells the library that the title of a document changed', async () => {
    takeReaderStateChange();
    render(<KbDocumentHeader workId="work-1" document={DOCUMENT} />);
    const title = screen.getByTestId('kb-workbench-document-title');
    fireEvent.change(title, { target: { value: 'Our voice' } });
    await act(async () => {
        fireEvent.blur(title);
    });
    expect(takeReaderStateChange()).toBe(true);
});
