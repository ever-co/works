import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
    FLEET_PUSH_CREDENTIAL_UNRESOLVED_REASON,
    describeFleetPushCredentialRefusal,
} from '@ever-works/contracts';

const { refresh, checkRepositoryName } = vi.hoisted(() => ({
    refresh: vi.fn(),
    checkRepositoryName: vi.fn(),
}));

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: Record<string, string>) =>
        [key, ...Object.values(values ?? {})].join(' '),
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({ refresh }) }));
vi.mock('@/app/actions/work-source-repository', () => ({ checkRepositoryName }));

import {
    mayHaveMovedRepository,
    repositoryNameCheckResult,
} from '@/lib/works/repository-name-check.shared';
import { RepositoryNameCheck } from './RepositoryNameCheck';

async function check() {
    render(
        <RepositoryNameCheck workId="w-1" movedHint="Run it again.">
            acme/recipes
        </RepositoryNameCheck>,
    );
    await userEvent.click(screen.getByTestId('repository-name-check'));
}

describe('RepositoryNameCheck', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('names the new repository, refreshes the page and says what to do next', async () => {
        checkRepositoryName.mockResolvedValue({
            outcome: 'moved',
            previous: 'acme/recipes',
            current: 'acme-kitchen/recipes',
        });
        await check();

        expect(await screen.findByRole('status')).toHaveTextContent(
            'moved acme/recipes acme-kitchen/recipes Run it again.',
        );
        expect(checkRepositoryName).toHaveBeenCalledWith('w-1');
        expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('says that nothing changed and leaves the page alone', async () => {
        checkRepositoryName.mockResolvedValue({ outcome: 'unchanged', current: 'acme/recipes' });
        await check();

        expect(await screen.findByRole('status')).toHaveTextContent('unchanged acme/recipes');
        expect(refresh).not.toHaveBeenCalled();
    });

    it('gives the reason of a refusal', async () => {
        checkRepositoryName.mockResolvedValue({
            outcome: 'refused',
            refusal: 'installationNoLongerCovers',
            previous: 'acme/recipes',
        });
        await check();

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'refusals.installationNoLongerCovers acme/recipes',
        );
    });

    it('can be tried again when the server gives no answer', async () => {
        checkRepositoryName.mockRejectedValue(new Error('offline'));
        await check();

        expect(await screen.findByRole('alert')).toHaveTextContent('failed');
        expect(screen.getByTestId('repository-name-check')).toBeEnabled();
    });
});

describe('repositoryNameCheckResult', () => {
    it('tells a new name from a new GitHub App installation for the same name', () => {
        const answer = { status: 'success', outcome: 'updated', changed: true } as const;

        expect(
            repositoryNameCheckResult({ ...answer, previous: 'acme/a', current: 'acme/b' }),
        ).toEqual({ outcome: 'moved', previous: 'acme/a', current: 'acme/b' });
        expect(
            repositoryNameCheckResult({ ...answer, previous: 'acme/a', current: 'Acme/a' }),
        ).toEqual({ outcome: 'reconnected', current: 'Acme/a' });
    });
});

describe('mayHaveMovedRepository', () => {
    it('knows the refusal of a run whose repository no installation covers', () => {
        const refusal = describeFleetPushCredentialRefusal(FLEET_PUSH_CREDENTIAL_UNRESOLVED_REASON);

        expect(mayHaveMovedRepository(`dispatch-failed: Task T-1, but ${refusal}.`)).toBe(true);
        expect(mayHaveMovedRepository('Workspace finalize failed')).toBe(false);
        expect(mayHaveMovedRepository(null)).toBe(false);
    });
});
