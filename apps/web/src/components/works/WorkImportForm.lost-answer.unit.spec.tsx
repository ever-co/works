import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const actions = vi.hoisted(() => ({
    analyzeRepository: vi.fn(),
    analyzeForLinking: vi.fn(),
    importWork: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn() }));

vi.mock('@/app/actions/dashboard/works', () => actions);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => router }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('./import', () => ({
    ImportSourceStep: (props: {
        sourceUrl: string;
        onSourceUrlChange: (url: string) => void;
        onAnalyze: () => void;
    }) => (
        <>
            <input
                aria-label="url"
                value={props.sourceUrl}
                onChange={(event) => props.onSourceUrlChange(event.target.value)}
            />
            <button onClick={props.onAnalyze}>analyze</button>
        </>
    ),
    ImportModeSelector: (props: { onSelectMode: (mode: string) => void }) => (
        <button onClick={() => props.onSelectMode('link_existing')}>link</button>
    ),
    ImportConfigureStep: (props: {
        workName: string;
        onWorkNameChange: (name: string) => void;
        onImport: () => void;
    }) => (
        <>
            <input
                aria-label="name"
                value={props.workName}
                onChange={(event) => props.onWorkNameChange(event.target.value)}
            />
            <button onClick={() => props.onImport()}>import</button>
        </>
    ),
    LinkExistingConfirm: (props: { open: boolean; onConfirm: (create: boolean) => void }) => {
        if (!props.open) return null;
        return <button onClick={() => props.onConfirm(true)}>confirm link</button>;
    },
}));

import { WorkImportForm } from './WorkImportForm';

const URL = 'https://git.example.com/ana/restaurants';
const ANALYZED = { owner: 'ana', repo: 'restaurants', sourceUrl: URL, structure: {} };
const lostConnection = () => new TypeError('Failed to fetch');

async function analyze() {
    render(<WorkImportForm user={{} as never} gitProvider="git" />);
    fireEvent.change(screen.getByLabelText('url'), { target: { value: URL } });
    fireEvent.click(screen.getByText('analyze'));
}

describe('WorkImportForm: no answer', () => {
    beforeEach(() => vi.resetAllMocks());
    afterEach(cleanup);

    it('goes back to the address that was typed when the analysis got no answer', async () => {
        actions.analyzeRepository.mockRejectedValue(lostConnection());
        await analyze();

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('noAnswer'));
        expect(screen.getByLabelText('url')).toHaveValue(URL);
    });

    it('keeps the name and asks to look first when the import got no answer', async () => {
        actions.analyzeRepository.mockResolvedValue({
            success: true,
            data: { ...ANALYZED, detectedType: 'awesome_readme' },
        });
        actions.importWork.mockRejectedValue(lostConnection());
        await analyze();
        fireEvent.change(await screen.findByLabelText('name'), {
            target: { value: 'Vegan restaurants' },
        });
        fireEvent.click(screen.getByText('import'));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('noAnswerToChange'));
        expect(screen.getByLabelText('name')).toHaveValue('Vegan restaurants');
        expect(router.push).not.toHaveBeenCalled();
    });

    it('stays on the choice when the link to a repository got no answer', async () => {
        actions.analyzeRepository.mockResolvedValue({
            success: true,
            data: { ...ANALYZED, detectedType: 'data_repo' },
        });
        actions.analyzeForLinking.mockRejectedValueOnce(lostConnection());
        actions.analyzeForLinking.mockResolvedValueOnce({ success: true, data: {} });
        actions.importWork.mockRejectedValue(lostConnection());
        await analyze();

        fireEvent.click(await screen.findByText('link'));
        await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith('noAnswer'));

        fireEvent.click(screen.getByText('link'));
        fireEvent.click(await screen.findByText('confirm link'));
        await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith('noAnswerToChange'));
        expect(screen.getByText('link')).toBeInTheDocument();
    });
});
