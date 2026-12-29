import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderInEnglish } from '@/lib/__tests__/english-texts';
import { lostConnection, noAnswerToChange, type } from '@/lib/__tests__/lost-connection';

const connections = vi.hoisted(() => ({ createRepoConnection: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('@/app/actions/repo-connections', () => connections);
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('sonner', () => ({ toast }));

import { RepositoriesSettings } from './RepositoriesSettings';

const ADDRESS = 'https://git.example.com/acme/site';

afterEach(cleanup);

it('keeps the form of a new repository when no answer came', async () => {
    connections.createRepoConnection.mockRejectedValue(lostConnection());
    renderInEnglish(<RepositoriesSettings repos={[]} installations={[]} />);
    fireEvent.click(screen.getByTestId('repo-add'));
    type(screen.getByTestId('repo-url'), ADDRESS);
    type(screen.getByTestId('repo-name'), 'Site');

    fireEvent.click(screen.getByTestId('repo-save'));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(noAnswerToChange));
    expect(screen.getByTestId<HTMLInputElement>('repo-url').value).toBe(ADDRESS);
});
