import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { KbUploadError } from '@/lib/kb/kb-uploads';

const { translate, uploadKbFileMock } = vi.hoisted(() => ({
    translate: (key: string) => key,
    uploadKbFileMock: vi.fn(),
}));

vi.mock('next-intl', () => ({ useTranslations: () => translate, useLocale: () => 'en' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/kb/kb-uploads', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/kb/kb-uploads')>()),
    uploadKbFile: uploadKbFileMock,
}));
vi.mock('./KbTreePanel', () => ({ KbTreePanel: () => null }));
vi.mock('./UploadDropZone', () => ({
    UploadDropZone: ({ onDrop }: { onDrop: (files: File[], targetClass: string) => void }) => (
        <button onClick={() => onDrop([new File(['a'], 'price-list.pdf')], 'freeform')}>
            drop
        </button>
    ),
}));
vi.mock('./UploadClassificationModal', () => ({
    UploadClassificationModal: ({
        files,
        onUpload,
    }: {
        files: File[];
        onUpload: (items: unknown) => void;
    }) => (
        <button onClick={() => onUpload(files.map((file) => ({ file, class: 'freeform' })))}>
            upload
        </button>
    ),
}));

import { WorkbenchUploadCoordinator } from './WorkbenchUploadCoordinator';

const UNEXPECTED = { statusCode: 500, message: 'Internal server error' };

it.each([
    ['serverFailedToChange', new KbUploadError('Internal server error', 500, UNEXPECTED)],
    ['noAnswerToChange', new KbUploadError('Upload failed (502)', 502)],
    ['noAnswerToChange', new KbUploadError('Network error during upload', 0)],
    ['The file is too large', new KbUploadError('-', 413, { message: 'The file is too large' })],
    ['uploadFailed', new KbUploadError('Upload failed (413)', 413)],
])('shows "%s" for a file that was not uploaded', async (text, error) => {
    uploadKbFileMock.mockRejectedValueOnce(error);
    render(<WorkbenchUploadCoordinator workId="work-1" />);

    fireEvent.click(screen.getByText('drop'));
    fireEvent.click(screen.getByText('upload'));

    expect(await screen.findByText(text)).toBeTruthy();
});
