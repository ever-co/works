import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps, ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CanvasArtifactView } from '@/components/ai/canvas/CanvasArtifactView';
import { ChatAttachmentChips } from '@/components/ai/ChatAttachments';
import { AttachmentStrip } from '@/components/common/composer/AttachmentStrip';
import type { ComposerFileAttachment } from '@/components/common/composer/attachments';
import { GenerationConsole } from '@/components/onboarding/GenerationConsole';
import { INITIAL_CONSOLE_STATE } from '@/components/onboarding/generation-console';
import { TasksScopedSection } from '@/components/tasks/TasksScopedSection';
import { LiveRun } from '@/components/work-agent/live-run';
import { GenerationProgress } from '@/components/works/detail/generator/GenerationProgress';
import { WorkStatusCard } from '@/components/works/detail/WorkStatusCard';
import { localeMessages } from './locale-messages';

const WORK = vi.hoisted(() => ({
    id: 'work-1',
    generateStatus: { status: 'generating', step: 'collect', progress: 40 },
}));

vi.mock('@/i18n/navigation', () => ({
    Link: () => null,
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/components/ai/ChatMarkdown', () => ({ ChatMarkdown: () => null }));
vi.mock('@/components/tasks/AddExistingTaskButton', () => ({ AddExistingTaskButton: () => null }));
vi.mock('@/components/works/detail/generator/CancelGenerationButton', () => ({
    CancelGenerationButton: () => null,
}));
vi.mock('@/components/works/detail/WorkDetailContext', () => ({
    useWorkDetail: () => ({ work: WORK }),
}));

type Work = ComponentProps<typeof WorkStatusCard>['work'];
type Tasks = ComponentProps<typeof TasksScopedSection>['tasks'];
type Run = ComponentProps<typeof LiveRun>['activeRun'];

const UPLOADING_FILE = {
    kind: 'file' as const,
    localId: 'file-1',
    file: new File(['x'], 'notes.txt', { type: 'text/plain' }),
    displayName: 'notes.txt',
    progress: 40,
    uploading: true,
};

const TASKS = ['done', 'done', 'todo', 'todo', 'todo'].map((status, index) => ({
    id: `task-${index}`,
    status,
})) as unknown as Tasks;

function canvas(component: 'progress' | 'gauge' | 'funnel', props: Record<string, unknown>) {
    return (
        <CanvasArtifactView
            artifact={{ id: '1', kind: 'component', title: '', component, props }}
        />
    );
}

function strip(attachment: ComposerFileAttachment) {
    return (
        <AttachmentStrip
            attachments={[attachment]}
            onRemove={vi.fn()}
            onRetry={vi.fn()}
            onPreview={vi.fn()}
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
        () => strip(UPLOADING_FILE),
    ],
    [
        'a folder in a prompt',
        () => strip({ ...UPLOADING_FILE, kind: 'folder-file', displayName: 'docs/a.md' }),
    ],
    [
        'the finished Tasks',
        () => <TasksScopedSection tasks={TASKS} scopeLabel="Work" scopeId="work-1" />,
    ],
    [
        'a run of the Work agent',
        () => (
            <LiveRun
                activeRun={
                    {
                        status: 'running',
                        progressPercent: 40,
                        summary: { worksCreated: 2, itemsCreated: 11 },
                    } as unknown as Run
                }
                logs={[]}
                labels={{
                    worksMetric: '',
                    itemsMetric: '',
                    emptyWaitingForUpdate: '',
                    emptyNoActiveRun: '',
                }}
            />
        ),
    ],
    [
        'the first generation',
        () => (
            <GenerationConsole
                state={{ ...INITIAL_CONSOLE_STATE, phase: 'generating', progress: 40 }}
                elapsedMs={0}
                onOpenWork={vi.fn()}
                onRetry={vi.fn()}
            />
        ),
    ],
    ['a generation', () => <GenerationProgress work={WORK as unknown as Work} />],
    ['the status of a Work', () => <WorkStatusCard work={WORK as unknown as Work} />],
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
