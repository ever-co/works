import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: { filename?: string }) => {
        if (values?.filename) return `${key} ${values.filename}`;
        return key;
    },
    useLocale: () => 'en',
}));
vi.mock('next/image', () => ({
    // eslint-disable-next-line @next/next/no-img-element -- a stand-in for next/image itself
    default: ({ src, onError }: { src: string; onError: () => void }) => (
        <img src={src} alt="" onError={onError} data-testid="picture" />
    ),
}));

import { TaskChatFiles } from './TaskChatFiles';

const url = '/api/works/work-1/kb/uploads/upload-1/download';

describe('TaskChatFiles', () => {
    it('opens a file by its name and shows its size', () => {
        render(
            <TaskChatFiles
                files={[
                    {
                        uploadId: 'upload-1',
                        filename: 'prices.pdf',
                        mimeType: 'application/pdf',
                        sizeBytes: 2048,
                        url,
                    },
                ]}
            />,
        );

        const link = screen.getByRole('link', { name: 'openFile prices.pdf' });
        expect(link.getAttribute('href')).toBe(url);
        expect(link.textContent).toContain('2');
        expect(screen.queryByTestId('picture')).toBeNull();
    });

    it('shows a picture small, and only its name when it does not load', () => {
        render(
            <TaskChatFiles
                files={[{ uploadId: 'upload-1', filename: 'shot.png', mimeType: 'image/png', url }]}
            />,
        );

        fireEvent.error(screen.getByTestId('picture'));

        expect(screen.queryByTestId('picture')).toBeNull();
        expect(screen.getByRole('link').textContent).toContain('shot.png');
    });

    it('still names a file nobody can open any more', () => {
        render(
            <TaskChatFiles
                files={[{ uploadId: 'gone', filename: 'old.pdf' }, { uploadId: 'unknown' }]}
            />,
        );

        expect(screen.queryByRole('link')).toBeNull();
        const [named, unnamed] = screen.getAllByRole('listitem');
        expect(named.textContent).toBe('old.pdfunavailable');
        expect(unnamed.textContent).toBe('unnamedunavailable');
    });
});
