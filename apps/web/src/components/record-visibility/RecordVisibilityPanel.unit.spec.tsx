import { act, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { RecordVisibilityView } from '@/lib/record-visibility';

const { getVisibility } = vi.hoisted(() => ({
    getVisibility: vi.fn<() => Promise<RecordVisibilityView | null>>(),
}));
vi.mock('@/app/actions/record-visibility', () => ({
    getRecordVisibilityAction: getVisibility,
    setRecordVisibilityResultAction: vi.fn(),
    setRecordTeamsResultAction: vi.fn(),
}));
vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));

import { RecordVisibilityPanel } from './RecordVisibilityPanel';

const VIEW: RecordVisibilityView = {
    visibility: 'organization',
    visibilityExplicit: false,
    teamIds: [],
    canEdit: true,
};
const LOAD_ERROR = 'Could not load the visibility.';

describe('RecordVisibilityPanel while the visibility loads', () => {
    let answer: (view: RecordVisibilityView | null) => void;

    beforeEach(() => {
        vi.useFakeTimers();
        const answers: ((view: RecordVisibilityView | null) => void)[] = [];
        getVisibility.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
        answer = (view) => answers.forEach((resolve) => resolve(view));
        render(
            <NextIntlClientProvider locale="en" messages={messages}>
                <RecordVisibilityPanel aggregate="goal" id="goal-1" showTeams />
            </NextIntlClientProvider>,
        );
    });
    afterEach(() => vi.useRealTimers());

    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

    it('says that it loads and keeps the room of both parts', async () => {
        expect(screen.getByRole('status')).toHaveTextContent('Loading visibility…');
        expect(screen.getByTestId('record-teams-editor-loading')).toBeInTheDocument();

        answer(VIEW);
        await wait(0);
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
        expect(screen.queryByTestId('record-teams-editor-loading')).not.toBeInTheDocument();
        expect(screen.getByTestId('visibility-control-select')).toHaveValue('automatic');
        expect(screen.getByTestId('record-teams-editor')).toBeInTheDocument();
    });

    it('says after twenty seconds that it could not load, and still takes a late answer', async () => {
        await wait(19_999);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        await wait(1);
        expect(screen.getByRole('alert')).toHaveTextContent(LOAD_ERROR);
        expect(screen.queryByTestId('record-teams-editor-loading')).not.toBeInTheDocument();

        answer(VIEW);
        await wait(0);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(screen.getByTestId('visibility-control-select')).toBeInTheDocument();
        expect(screen.getByTestId('record-teams-editor')).toBeInTheDocument();
    });

    it('says that it could not load when the record is not found', async () => {
        answer(null);
        await wait(0);
        expect(screen.getByRole('alert')).toHaveTextContent(LOAD_ERROR);
        expect(screen.queryByTestId('record-teams-editor-loading')).not.toBeInTheDocument();
    });

    it('stays without an error after an answer in time', async () => {
        answer(VIEW);
        await wait(30_000);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
});
