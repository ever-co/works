import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
    CREATE_WORK_DRAFT_STORAGE_KEY,
    type CreateWorkDraftFields,
} from '@/lib/works/create-work-draft.shared';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
    Link: ({ children }: { children?: React.ReactNode }) => <a>{children}</a>,
}));

const analyzeRepository = vi.fn();
const importWork = vi.fn();
vi.mock('@/app/actions/dashboard/works', () => ({
    analyzeRepository: (...args: unknown[]) => analyzeRepository(...args),
    importWork: (...args: unknown[]) => importWork(...args),
    analyzeForLinking: vi.fn(),
}));

interface SourceStepProps {
    sourceMethod: string;
    sourceUrl: string;
    onSourceMethodChange: (method: 'url' | 'repository') => void;
    onSourceUrlChange: (url: string) => void;
    onAnalyze: () => void;
}

interface ConfigureStepProps {
    workName: string;
    sync: boolean;
    restoreWorksConfig: boolean;
    awesomeReadmeImportMode: string;
    onWorkNameChange: (name: string) => void;
    onSyncChange: (sync: boolean) => void;
    onImport: () => void;
}

vi.mock('./import', () => ({
    ImportModeSelector: () => null,
    LinkExistingConfirm: () => null,
    ImportSourceStep: ({
        sourceMethod,
        sourceUrl,
        onSourceMethodChange,
        onSourceUrlChange,
        onAnalyze,
    }: SourceStepProps) => (
        <div data-testid="source-step" data-method={sourceMethod}>
            <input
                aria-label="address"
                value={sourceUrl}
                onChange={(event) => onSourceUrlChange(event.target.value)}
            />
            <button type="button" onClick={() => onSourceMethodChange('repository')}>
                pick a repository
            </button>
            <button type="button" onClick={onAnalyze}>
                analyze
            </button>
        </div>
    ),
    ImportConfigureStep: ({
        workName,
        sync,
        restoreWorksConfig,
        awesomeReadmeImportMode,
        onWorkNameChange,
        onSyncChange,
        onImport,
    }: ConfigureStepProps) => (
        <div
            data-testid="configure-step"
            data-choices={JSON.stringify({ sync, restoreWorksConfig, awesomeReadmeImportMode })}
        >
            <input
                aria-label="name"
                value={workName}
                onChange={(event) => onWorkNameChange(event.target.value)}
            />
            <button type="button" onClick={() => onSyncChange(true)}>
                keep in sync
            </button>
            <button type="button" onClick={() => onImport()}>
                import
            </button>
        </div>
    ),
}));

import { WorkImportForm } from './WorkImportForm';

type WorkImportFormProps = React.ComponentProps<typeof WorkImportForm>;

const USER = { id: 'u-1', email: 'u@example.com' } as WorkImportFormProps['user'];
const ADDRESS = 'https://github.com/acme/awesome-tools';

const TYPED: CreateWorkDraftFields = {
    sourceMethod: 'repository',
    sourceUrl: ADDRESS,
    workName: 'Our tools',
    nameEdited: true,
    sync: true,
    restoreWorksConfig: false,
    awesomeReadmeImportMode: 'reuse_source',
};

function renderForm(props: Partial<WorkImportFormProps> = {}) {
    return render(<WorkImportForm user={USER} gitProvider="github" {...props} />);
}

function analysisOf(repo: string) {
    return {
        success: true,
        data: {
            sourceUrl: `https://github.com/acme/${repo}`,
            owner: 'acme',
            repo,
            detectedType: 'awesome_readme',
        },
    };
}

function choicesShown(): unknown {
    return JSON.parse(screen.getByTestId('configure-step').dataset.choices ?? 'null');
}

async function analyze(): Promise<void> {
    fireEvent.click(screen.getByText('analyze'));
    await screen.findByTestId('configure-step');
}

describe('WorkImportForm: fields kept across a Connect sign-in', () => {
    afterEach(() => {
        window.sessionStorage.clear();
        analyzeRepository.mockReset();
        importWork.mockReset();
    });

    it('opens the first step with the address typed before the sign-in', () => {
        renderForm({ draft: TYPED });

        expect(screen.getByLabelText('address')).toHaveValue(ADDRESS);
        expect(screen.getByTestId('source-step').dataset.method).toBe('repository');
        expect(analyzeRepository).not.toHaveBeenCalled();
    });

    it('keeps the typed name and the choices when the same address is analyzed again', async () => {
        analyzeRepository.mockResolvedValue(analysisOf('awesome-tools'));
        renderForm({ draft: TYPED });

        await analyze();

        expect(analyzeRepository).toHaveBeenCalledWith(ADDRESS, 'github');
        expect(screen.getByLabelText('name')).toHaveValue('Our tools');
        expect(choicesShown()).toEqual({
            sync: true,
            restoreWorksConfig: false,
            awesomeReadmeImportMode: 'reuse_source',
        });
    });

    it('still suggests a name and the usual choices for another address', async () => {
        analyzeRepository.mockResolvedValue(analysisOf('other-list'));
        renderForm({ draft: TYPED });

        fireEvent.change(screen.getByLabelText('address'), {
            target: { value: 'https://github.com/acme/other-list' },
        });
        await analyze();

        expect(screen.getByLabelText('name')).toHaveValue('Other List');
        expect(choicesShown()).toEqual({
            sync: true,
            restoreWorksConfig: true,
            awesomeReadmeImportMode: 'clone',
        });
    });

    it('tells the page what is typed, without a login in the address', () => {
        const onDraftChange = vi.fn();
        renderForm({ onDraftChange });

        fireEvent.click(screen.getByText('pick a repository'));
        fireEvent.change(screen.getByLabelText('address'), {
            target: { value: 'https://me:secret@github.com/acme/awesome-tools' },
        });

        expect(onDraftChange).toHaveBeenLastCalledWith({
            sourceMethod: 'repository',
            sourceUrl: ADDRESS,
            workName: '',
            nameEdited: false,
            sync: false,
            restoreWorksConfig: true,
            awesomeReadmeImportMode: 'clone',
        });
        expect(JSON.stringify(onDraftChange.mock.calls)).not.toContain('secret');
    });

    it('forgets the kept fields once the import has started', async () => {
        window.sessionStorage.setItem(
            CREATE_WORK_DRAFT_STORAGE_KEY,
            JSON.stringify({ form: 'import', fields: TYPED }),
        );
        analyzeRepository.mockResolvedValue(analysisOf('awesome-tools'));
        importWork.mockResolvedValue({ success: true, workId: 'w1' });
        renderForm({ draft: TYPED });

        await analyze();
        fireEvent.click(screen.getByText('import'));

        await waitFor(() =>
            expect(window.sessionStorage.getItem(CREATE_WORK_DRAFT_STORAGE_KEY)).toBeNull(),
        );
    });
});
