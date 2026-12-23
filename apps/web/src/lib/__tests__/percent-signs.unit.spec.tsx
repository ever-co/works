import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CanvasArtifactView } from '@/components/ai/canvas/CanvasArtifactView';
import { ChatAttachmentChips } from '@/components/ai/ChatAttachments';
import { AttachmentStrip } from '@/components/common/composer/AttachmentStrip';
import { localeMessages } from './locale-messages';

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/components/ai/ChatMarkdown', () => ({ ChatMarkdown: () => null }));

const UPLOADING_FILE = {
    kind: 'file' as const,
    localId: 'file-1',
    file: new File(['x'], 'notes.txt', { type: 'text/plain' }),
    displayName: 'notes.txt',
    progress: 40,
    uploading: true,
};

function canvas(component: 'progress' | 'gauge' | 'funnel', props: Record<string, unknown>) {
    return (
        <CanvasArtifactView
            artifact={{ id: '1', kind: 'component', title: '', component, props }}
        />
    );
}

const PLACES: Array<[string, () => ReactElement]> = [
    [
        'a progress bar of the chat',
        () => canvas('progress', { bars: [{ label: 'AI', percent: 40 }] }),
    ],
    ['a gauge of the chat', () => canvas('gauge', { label: 'Cap', percent: 40 })],
    [
        'a funnel of the chat',
        () =>
            canvas('funnel', {
                stages: [
                    { label: 'Visits', value: 500 },
                    { label: 'Orders', value: 200 },
                ],
            }),
    ],
    [
        'a file in the chat',
        () => <ChatAttachmentChips items={[UPLOADING_FILE]} onRemove={vi.fn()} />,
    ],
    [
        'a file in a prompt',
        () => <AttachmentStrip attachments={[UPLOADING_FILE]} onRemove={vi.fn()} />,
    ],
    [
        'a folder in a prompt',
        () => (
            <AttachmentStrip
                attachments={[{ ...UPLOADING_FILE, kind: 'folder-file', displayName: 'docs/a.md' }]}
                onRemove={vi.fn()}
            />
        ),
    ],
];

function textIn(locale: string, content: ReactElement): string {
    const { container } = render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            {content}
        </NextIntlClientProvider>,
    );
    return container.textContent ?? '';
}

describe('the percent sign', () => {
    it.each(PLACES)('stands before the number in Turkish: %s', (_place, content) => {
        const text = textIn('tr', content());
        expect(text).toContain('%40');
        expect(text).not.toContain('40%');
    });

    it.each(PLACES)('stays after the number in English: %s', (_place, content) => {
        expect(textIn('en', content())).toContain('40%');
    });
});
