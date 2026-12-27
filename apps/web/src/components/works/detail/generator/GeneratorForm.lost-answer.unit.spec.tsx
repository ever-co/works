import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { GenerateStatusType } from '@/lib/api/enums';
import { outdatedPageError } from '@/lib/__tests__/unanswered-action';

// One stable function, so the schema effect does not re-run on every render.
const translate = (key: string) => key;
vi.mock('next-intl', () => ({ useTranslations: () => translate }));
const router = { push: vi.fn(), back: vi.fn(), refresh: vi.fn(), replace: vi.fn() };
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => router,
    Link: ({ children }: { children?: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const generateItems = vi.fn();
const updateItems = vi.fn();
const updateWorkTemplate = vi.fn();
const switchWebsiteTemplate = vi.fn();
const getWorkForStatusRefresh = vi.fn();
const getWorkGenerationStatusAction = vi.fn();
vi.mock('@/app/actions/dashboard/generator', () => ({
    generateItems: (...args: unknown[]) => generateItems(...args),
    updateItems: (...args: unknown[]) => updateItems(...args),
    checkPromptTopic: async () => ({ offTopic: false }),
}));
vi.mock('@/app/actions/dashboard/generator-form', () => ({
    getFormSchema: async () => ({ success: false }),
}));
vi.mock('@/app/actions/dashboard/works', () => ({
    updateWorkTemplate: (...args: unknown[]) => updateWorkTemplate(...args),
    getWorkForStatusRefresh: (...args: unknown[]) => getWorkForStatusRefresh(...args),
}));
vi.mock('@/app/actions/onboarding/generation-status', () => ({
    getWorkGenerationStatusAction: (...args: unknown[]) => getWorkGenerationStatusAction(...args),
}));
vi.mock('@/app/actions/dashboard/deploy', () => ({
    switchWebsiteTemplate: (...args: unknown[]) => switchWebsiteTemplate(...args),
}));
// One stable object, so the schema effect does not re-run on every render.
const providerSelection = {
    providers: {},
    handleProviderChange: vi.fn(),
    buildSelectedProviders: () => ({}),
    getUnconfiguredProviders: () => [],
    syncResolvedPipeline: vi.fn(),
};
vi.mock('@/lib/hooks/use-provider-selection', () => ({
    useProviderSelection: () => providerSelection,
}));
vi.mock('../WorkDetailContext', () => ({
    useWorkDetail: () => ({ updateGenerateStatus: vi.fn() }),
}));
// Sections that play no part in the start.
vi.mock('./UpdateItemsFields', () => ({ UpdateItemsFields: () => null }));
vi.mock('./DynamicPluginFields', () => ({ DynamicPluginFields: () => null }));
vi.mock('./GenerationProgress', () => ({ GenerationProgress: () => <p>progress</p> }));
vi.mock('@/components/works/shared/ProviderSelectionSection', () => ({
    ProviderSelectionSection: () => null,
}));
vi.mock('@/components/works/shared/WebsiteTemplateSelector', () => ({
    WebsiteTemplateSelector: (props: {
        onChange: (id: string) => void;
        helperLinkOnClick?: () => void;
    }) => (
        <>
            <button type="button" onClick={props.helperLinkOnClick}>
                unlock template
            </button>
            <button type="button" onClick={() => props.onChange('minimal')}>
                pick template
            </button>
        </>
    ),
}));

import { GeneratorForm } from './GeneratorForm';

const PROMPT = 'List vegan restaurants in Lisbon';
const ranAt = (startedAt: string) => ({ lastRun: { generation: { startedAt } } });
const LAST_WEEK = ranAt('2026-12-17T09:00:00.000Z');
const JUST_NOW = ranAt('2026-12-24T09:00:00.000Z');
const WORK = { id: 'work-1', name: 'Restaurants', description: '', ...LAST_WEEK } as never;
const NEW_WORK = {} as never;
const GENERATED = {
    metadata: { initial_prompt: PROMPT, last_request_data: { prompt: PROMPT } },
} as never;
const RUNNING = { generateStatus: { status: GenerateStatusType.GENERATING } };
const IDLE = { generateStatus: { status: GenerateStatusType.GENERATED }, ...LAST_WEEK };
const ENDED = { generateStatus: { status: GenerateStatusType.GENERATED }, ...JUST_NOW };
const IS_RUNNING = { success: false, error: 'already generating', isGenerationRunning: true };
const lostConnection = () => new TypeError('Failed to fetch');

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const promptField = () => screen.getByPlaceholderText<HTMLTextAreaElement>('promptPlaceholder');

function openForm({ config = NEW_WORK, work = WORK } = {}) {
    render(<GeneratorForm workId="work-1" work={work} config={config} websiteTemplates={[]} />);
}

async function press(name: string) {
    fireEvent.click(screen.getByRole('button', { name }));
    await pass(0);
}

async function typeAndStart() {
    fireEvent.change(promptField(), { target: { value: PROMPT } });
    await press('startGeneration');
}

describe('GeneratorForm: no answer to a start', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.resetAllMocks();
        getWorkForStatusRefresh.mockResolvedValue(IDLE);
        getWorkGenerationStatusAction.mockResolvedValue({ ok: false, reason: 'error' });
        updateWorkTemplate.mockResolvedValue({ success: true });
    });
    afterEach(() => {
        cleanup();
        vi.useRealTimers();
    });

    it('says so next to the form and keeps what was typed', async () => {
        generateItems.mockRejectedValue(lostConnection());
        openForm();
        await typeAndStart();

        expect(screen.getByRole('alert').textContent).toBe('noAnswer');
        expect(promptField().value).toBe(PROMPT);
        expect(screen.getByRole('button', { name: 'startGeneration' })).toHaveProperty(
            'disabled',
            false,
        );
    });

    it('says so for an update of the items as well', async () => {
        updateItems.mockRejectedValue(lostConnection());
        openForm({ config: GENERATED });
        await press('updateItems');

        expect(screen.getByRole('alert').textContent).toBe('noAnswer');
    });

    it('starts on the second press and takes the sentence away', async () => {
        generateItems.mockRejectedValueOnce(lostConnection());
        generateItems.mockResolvedValueOnce({ success: true });
        openForm();
        await typeAndStart();
        await press('startGeneration');

        expect(generateItems).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.getByText('progress')).toBeTruthy();
    });

    it('shows the progress when the first press had arrived and the second is refused', async () => {
        generateItems.mockRejectedValueOnce(lostConnection());
        generateItems.mockResolvedValueOnce(IS_RUNNING);
        openForm();
        await typeAndStart();
        await press('startGeneration');

        expect(screen.getByText('progress')).toBeTruthy();
        expect(toast.error).not.toHaveBeenCalled();
    });

    it('asks to log in again when the session ended meanwhile', async () => {
        generateItems.mockRejectedValueOnce(lostConnection());
        getWorkForStatusRefresh.mockResolvedValue(null);
        getWorkGenerationStatusAction.mockResolvedValue({ ok: false, reason: 'unauthenticated' });
        openForm();
        await typeAndStart();
        await press('startGeneration');

        expect(screen.getByRole('alert').textContent).toBe('unauthorizedLogin');
        expect(generateItems).toHaveBeenCalledTimes(1);
        expect(promptField().value).toBe(PROMPT);
    });

    it('starts no second generation when the first one runs', async () => {
        generateItems.mockRejectedValueOnce(lostConnection());
        getWorkForStatusRefresh.mockResolvedValue(RUNNING);
        openForm();
        await typeAndStart();
        await press('startGeneration');

        expect(generateItems).toHaveBeenCalledTimes(1);
        expect(screen.getByText('progress')).toBeTruthy();
    });

    it('starts no second generation when the first one has run and ended meanwhile', async () => {
        generateItems.mockRejectedValueOnce(lostConnection());
        generateItems.mockResolvedValueOnce({ success: true });
        getWorkForStatusRefresh.mockResolvedValue(ENDED);
        openForm();
        await typeAndStart();
        await press('startGeneration');

        expect(generateItems).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('alert').textContent).toBe('noAnswerToChange');

        await press('startGeneration');
        expect(generateItems).toHaveBeenCalledTimes(2);
    });

    it('starts no second generation while there is still no answer', async () => {
        generateItems.mockRejectedValueOnce(lostConnection());
        getWorkForStatusRefresh.mockRejectedValueOnce(lostConnection());
        getWorkForStatusRefresh.mockResolvedValue(RUNNING);
        openForm();
        await typeAndStart();
        await press('startGeneration');

        expect(generateItems).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('alert').textContent).toBe('noAnswer');

        await pass(3_000);
        expect(screen.getByText('progress')).toBeTruthy();
    });

    it('starts no second generation when the question about the first one fails', async () => {
        generateItems.mockRejectedValueOnce(lostConnection());
        getWorkForStatusRefresh.mockResolvedValueOnce(null);
        getWorkForStatusRefresh.mockResolvedValue(ENDED);
        openForm();
        await typeAndStart();
        await press('startGeneration');

        expect(generateItems).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('alert').textContent).toBe('noAnswer');

        await pass(3_000);
        expect(screen.getByRole('alert').textContent).toBe('noAnswerToChange');
        expect(generateItems).toHaveBeenCalledTimes(1);
    });

    it('keeps the form when somebody else started before the first press', async () => {
        generateItems.mockResolvedValueOnce(IS_RUNNING);
        openForm();
        await typeAndStart();

        expect(toast.error).toHaveBeenCalledWith('already generating');
        expect(promptField().value).toBe(PROMPT);
    });

    it('finds out by itself that the start had arrived', async () => {
        generateItems.mockRejectedValue(lostConnection());
        getWorkForStatusRefresh.mockRejectedValueOnce(lostConnection());
        getWorkForStatusRefresh.mockResolvedValueOnce(null);
        getWorkForStatusRefresh.mockResolvedValueOnce(IDLE);
        getWorkForStatusRefresh.mockResolvedValueOnce(RUNNING);
        openForm();
        await typeAndStart();

        await pass(9_000);
        expect(screen.getByRole('alert').textContent).toBe('noAnswer');
        expect(router.refresh).not.toHaveBeenCalled();

        await pass(3_000);
        expect(screen.getByText('progress')).toBeTruthy();
        expect(router.refresh).toHaveBeenCalledTimes(1);
    });

    it('finds out by itself that the generation has run and ended', async () => {
        generateItems.mockRejectedValue(lostConnection());
        getWorkForStatusRefresh.mockResolvedValue(ENDED);
        openForm();
        await typeAndStart();
        await pass(30_000);

        expect(screen.getByRole('alert').textContent).toBe('noAnswerToChange');
        expect(promptField().value).toBe(PROMPT);
        expect(getWorkForStatusRefresh).toHaveBeenCalledTimes(1);
    });

    it('stops asking after two minutes', async () => {
        generateItems.mockRejectedValue(lostConnection());
        openForm();
        await typeAndStart();
        await pass(130_000);
        const asked = getWorkForStatusRefresh.mock.calls.length;
        await pass(60_000);

        expect(asked).toBeGreaterThan(30);
        expect(getWorkForStatusRefresh).toHaveBeenCalledTimes(asked);
    });

    it('stops asking when the page is left', async () => {
        generateItems.mockRejectedValue(lostConnection());
        openForm();
        await typeAndStart();
        cleanup();
        await pass(10_000);

        expect(getWorkForStatusRefresh).not.toHaveBeenCalled();
    });

    it('asks to copy the text and reload when the page is older than the web app', async () => {
        generateItems.mockRejectedValue(outdatedPageError());
        openForm();
        await typeAndStart();

        expect(screen.getByRole('alert').textContent).toBe('outdatedPage');
        expect(promptField().value).toBe(PROMPT);
    });

    it('says the same when a release was the reason for the lost connection', async () => {
        generateItems.mockRejectedValue(lostConnection());
        getWorkForStatusRefresh.mockRejectedValue(outdatedPageError());
        openForm();
        await typeAndStart();
        await pass(3_000);

        expect(screen.getByRole('alert').textContent).toBe('outdatedPage');
        expect(promptField().value).toBe(PROMPT);
        expect(router.refresh).not.toHaveBeenCalled();
    });

    it('starts nothing when the choice of the template got no answer', async () => {
        updateWorkTemplate.mockRejectedValue(lostConnection());
        openForm();
        fireEvent.click(screen.getByText('pick template'));
        await typeAndStart();
        await pass(10_000);

        expect(screen.getByRole('alert').textContent).toBe('noAnswer');
        expect(generateItems).not.toHaveBeenCalled();
        expect(getWorkForStatusRefresh).not.toHaveBeenCalled();
    });

    it('says so when the switch to another template got no answer', async () => {
        switchWebsiteTemplate.mockRejectedValue(lostConnection());
        openForm({
            config: GENERATED,
            work: { ...(WORK as object), websiteRepositoryInitialized: true } as never,
        });
        fireEvent.click(screen.getByText('unlock template'));
        fireEvent.click(screen.getByText('pick template'));
        await press('updateItems');
        await press('form.websiteTemplate.switchConfirmButton');

        expect(screen.getByRole('alert').textContent).toBe('noAnswer');
        expect(screen.getByRole('button', { name: 'updateItems' })).toHaveProperty(
            'disabled',
            false,
        );
    });
});
