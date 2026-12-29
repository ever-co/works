import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Work } from '@/lib/api/types-only';

const { translate } = vi.hoisted(() => ({
    translate: vi.fn((key: string, _values?: Record<string, unknown>) => key),
}));
vi.mock('next-intl', () => ({
    useTranslations: () => translate,
}));
// `Button` pulls in the locale-aware Link, which resolves `next/navigation`
// through next-intl — unavailable under jsdom.
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('sonner', () => ({
    toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/app/actions/dashboard', () => ({
    deleteWork: vi.fn(),
    // APW-01 T39 — the App Work deploy target (APW-06's route, `404` today).
    getAppDeleteTarget: vi.fn(),
    // APW-06 T59 (7e53baced) — the dialog now reads what deleting removes and keeps.
    getAppDeletionPreview: vi.fn(),
}));
// Only owners see the danger zone at all. The gate under test is the
// kind's, not the role's, so the permission is granted up front.
vi.mock('../WorkDetailContext', () => ({
    useWorkPermissions: () => ({ canDelete: true }),
}));

import { toast } from 'sonner';
import { onWorkGone } from '@/components/works/work-gone';
import { DeleteComponent } from './DeleteComponent';
import { deleteWork, getAppDeleteTarget, getAppDeletionPreview } from '@/app/actions/dashboard';
import type { AppDeletionPreviewResponse } from '@/lib/api/work';

const REPOSITORY_CHECKBOXES = [
    'deleteDataRepository',
    'deleteMarkdownRepository',
    'deleteWebsiteRepository',
];

/** APW-01 T39 — the App Work's own labels, which replace the three above. */
const APP_CHECKBOXES = ['deleteAppStoredData', 'deleteAppFork'];

function makeWork(kind: string): Work {
    return { id: 'w1', name: 'Platform', slug: 'platform', kind } as unknown as Work;
}

/**
 * An App Work as the API answers it: the Work Repository is recorded under the
 * `website` role ONLY, and `createdByThisWork` says whether THIS Work asked for the
 * fork (`AppWorkCreateService.buildWorkData`, `:1175-1191`).
 */
function makeAppWork(
    overrides: {
        relation?: 'fork' | 'private-copy' | 'link';
        createdByThisWork?: boolean;
    } = {},
): Work {
    const relation = overrides.relation ?? 'fork';
    const createdByThisWork = overrides.createdByThisWork ?? relation !== 'link';
    return {
        id: 'w-app',
        name: 'Cal.diy',
        slug: 'cal-diy',
        kind: 'app',
        owner: 'apw-e2e-user',
        sourceRepository: {
            type:
                relation === 'link'
                    ? 'app_link'
                    : relation === 'private-copy'
                      ? 'app_private_copy'
                      : 'app_fork',
            owner: 'apw-e2e-user',
            repo: 'cal-diy',
            relatedRepositories: { website: { owner: 'apw-e2e-user', repo: 'cal-diy' } },
            createdByThisWork,
        },
    } as unknown as Work;
}

/**
 * APW-06 T59 (7e53baced) — `GET /api/works/:id/app-deletion-preview` for a deployed App on
 * the member's own cluster: one workload removed, one volume kept unless stored data goes too.
 */
function makePreview(
    overrides: Partial<AppDeletionPreviewResponse> = {},
): AppDeletionPreviewResponse {
    return {
        target: 'your-cluster',
        deployed: true,
        deleting: false,
        stateUnreadable: false,
        deployInProgress: false,
        removes: [{ kind: 'Component', name: 'web' }],
        keeps: [{ kind: 'PersistentVolumeClaim', label: 'Postgres data', sizeGiB: 5 }],
        destroysWithData: [{ kind: 'PersistentVolumeClaim', label: 'Postgres data', sizeGiB: 5 }],
        ...overrides,
    };
}

/** The dialog's own delete button, after the Work-name confirmation is typed. */
function confirmWorkName(name: string): void {
    fireEvent.change(screen.getByPlaceholderText(name), { target: { value: name } });
}

async function openDeleteDialog() {
    fireEvent.click(screen.getByText('deleteButton'));
    // The name-confirmation block renders for every kind, so it is the
    // signal that the dialog has mounted.
    await screen.findByText('confirmWorkName');
}

describe('DeleteComponent — repository options per Work kind', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(deleteWork).mockResolvedValue({ success: true } as never);
        // APW-01 T39: APW-06's `GET /api/works/:id/app-target` is not mounted, and
        // `getAppDeleteTarget` reports that `404` as `none`.
        vi.mocked(getAppDeleteTarget).mockResolvedValue({ success: true, target: 'none' });
    });

    it('offers every repository checkbox for a default (generated) Work', async () => {
        render(<DeleteComponent work={makeWork('default')} />);
        await openDeleteDialog();

        expect(screen.getByText('deleteOptions')).toBeInTheDocument();
        for (const label of REPOSITORY_CHECKBOXES) {
            expect(screen.getByText(label)).toBeInTheDocument();
        }
    });

    // Self-build slice D (EW-766): a Repository Work's "data repository" IS
    // the user's own code repository and the API refuses to delete it, so
    // the dialog must not even suggest it — nor the work/website roles the
    // kind never provisions.
    it('offers no repository checkbox at all for a Repository Work', async () => {
        render(<DeleteComponent work={makeWork('repo')} />);
        await openDeleteDialog();

        expect(screen.queryByText('deleteOptions')).not.toBeInTheDocument();
        for (const label of REPOSITORY_CHECKBOXES) {
            expect(screen.queryByText(label)).not.toBeInTheDocument();
        }
        expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    });

    it('deletes a Repository Work without asking the API to delete any repository', async () => {
        render(<DeleteComponent work={makeWork('repo')} />);
        await openDeleteDialog();

        fireEvent.change(screen.getByPlaceholderText('Platform'), {
            target: { value: 'Platform' },
        });
        fireEvent.click(screen.getByText('deleteConfirmButton'));

        await waitFor(() =>
            expect(deleteWork).toHaveBeenCalledWith('w1', {
                delete_data_repository: false,
                delete_markdown_repository: false,
                delete_website_repository: false,
            }),
        );
    });

    it('keeps the dialog and the typed name when no answer arrives', async () => {
        vi.mocked(deleteWork).mockRejectedValueOnce(new TypeError('Failed to fetch'));
        render(<DeleteComponent work={makeWork('repo')} />);
        await openDeleteDialog();
        confirmWorkName('Platform');

        fireEvent.click(screen.getByText('deleteConfirmButton'));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('noAnswerToChange'));
        expect(screen.getByPlaceholderText('Platform')).toHaveValue('Platform');
    });
});

describe('DeleteComponent — the name of each repository a box deletes', () => {
    /** Marie linked their own `recipes-data`; the other two are named after the slug. */
    const RECIPES = {
        id: 'w-recipes',
        name: 'Recipes',
        slug: 'recipes',
        kind: 'directory',
        owner: 'marie',
        sourceRepository: {
            type: 'link_existing',
            relatedRepositories: { data: { owner: 'marie-kitchen', repo: 'recipes-data' } },
        },
    } as unknown as Work;

    async function deleteRecipes(): Promise<void> {
        render(<DeleteComponent work={RECIPES} />);
        await openDeleteDialog();
        fireEvent.click(screen.getByRole('checkbox', { name: /deleteDataRepository/ }));
        confirmWorkName('Recipes');
        fireEvent.click(screen.getByText('deleteConfirmButton'));
        await waitFor(() => expect(toast.success).toHaveBeenCalled());
    }

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('shows owner/name in each box, the recorded name before the one after the slug', async () => {
        render(<DeleteComponent work={RECIPES} />);
        await openDeleteDialog();

        const boxes = screen.getAllByRole('checkbox');
        const names = [
            /deleteDataRepository.*marie-kitchen\/recipes-data$/,
            /deleteMarkdownRepository.*marie\/recipes$/,
            /deleteWebsiteRepository.*marie\/recipes-website$/,
        ];
        expect(boxes).toHaveLength(names.length);
        names.forEach((name, index) => {
            expect(boxes[index]).toHaveAccessibleName(name);
        });
    });

    /** Ever Works Git storage: one repository for the data and the README, recorded for both. */
    const ONE_REPOSITORY = {
        ...RECIPES,
        owner: 'example-cloud',
        sourceRepository: {
            type: 'data_repo',
            relatedRepositories: {
                data: { owner: 'example-cloud', repo: 'marie-recipes' },
                work: { owner: 'Example-Cloud', repo: 'Marie-Recipes' },
            },
        },
    } as unknown as Work;

    it('has one box for a repository that holds both the data and the README', async () => {
        render(<DeleteComponent work={ONE_REPOSITORY} />);
        await openDeleteDialog();

        const boxes = screen.getAllByRole('checkbox');
        expect(boxes).toHaveLength(2);
        expect(boxes[0]).toHaveAccessibleName(
            /deleteDataAndMarkdownRepository.*deleteDataAndMarkdownRepositoryDescription.*example-cloud\/marie-recipes$/,
        );
        expect(boxes[1]).toHaveAccessibleName(/deleteWebsiteRepository/);
    });

    /**
     * The data was imported from `acme/recipes`, so the API answers `acme` as the owner; the README
     * and the website are Marie's own.
     */
    const IMPORTED = {
        ...RECIPES,
        owner: 'acme',
        sourceRepository: {
            type: 'data_repo',
            relatedRepositories: { data: { owner: 'acme', repo: 'recipes' } },
        },
        repositoryNames: {
            data: 'acme/recipes',
            markdown: 'marie/recipes',
            website: 'marie/recipes-website',
        },
    } as unknown as Work;

    it('shows the names the API answers when the data belongs to another account', async () => {
        render(<DeleteComponent work={IMPORTED} />);
        await openDeleteDialog();

        const boxes = screen.getAllByRole('checkbox');
        const names = [
            /deleteDataRepository.*acme\/recipes$/,
            /deleteMarkdownRepository.*marie\/recipes$/,
            /deleteWebsiteRepository.*marie\/recipes-website$/,
        ];
        expect(boxes).toHaveLength(names.length);
        names.forEach((name, index) => {
            expect(boxes[index]).toHaveAccessibleName(name);
        });
    });

    it('deletes the README repository alone when only its box is ticked', async () => {
        vi.mocked(deleteWork).mockResolvedValue({ success: true } as never);
        render(<DeleteComponent work={IMPORTED} />);
        await openDeleteDialog();
        fireEvent.click(screen.getByRole('checkbox', { name: /marie\/recipes$/ }));
        confirmWorkName('Recipes');
        fireEvent.click(screen.getByText('deleteConfirmButton'));

        await waitFor(() => expect(deleteWork).toHaveBeenCalledTimes(1));
        expect(deleteWork).toHaveBeenLastCalledWith('w-recipes', {
            delete_data_repository: false,
            delete_markdown_repository: true,
            delete_website_repository: false,
        });
    });

    it('has one box when the API answers one name for the data and the README', async () => {
        const shared = {
            ...IMPORTED,
            repositoryNames: {
                data: 'example-cloud/marie-recipes',
                markdown: 'Example-Cloud/Marie-Recipes',
                website: 'marie/recipes-website',
            },
        } as unknown as Work;
        render(<DeleteComponent work={shared} />);
        await openDeleteDialog();

        const boxes = screen.getAllByRole('checkbox');
        expect(boxes).toHaveLength(2);
        expect(boxes[0]).toHaveAccessibleName(
            /deleteDataAndMarkdownRepository.*example-cloud\/marie-recipes$/,
        );
        expect(boxes[1]).toHaveAccessibleName(/deleteWebsiteRepository.*marie\/recipes-website$/);
    });

    it('asks once for that repository, and for nothing when its box is not ticked', async () => {
        vi.mocked(deleteWork).mockResolvedValue({ success: true } as never);
        render(<DeleteComponent work={ONE_REPOSITORY} />);
        await openDeleteDialog();
        confirmWorkName('Recipes');

        fireEvent.click(screen.getByText('deleteConfirmButton'));
        await waitFor(() => expect(deleteWork).toHaveBeenCalledTimes(1));
        expect(deleteWork).toHaveBeenLastCalledWith('w-recipes', {
            delete_data_repository: false,
            delete_markdown_repository: false,
            delete_website_repository: false,
        });

        fireEvent.click(screen.getByRole('checkbox', { name: /deleteDataAndMarkdownRepository/ }));
        fireEvent.click(screen.getByText('deleteConfirmButton'));
        await waitFor(() => expect(deleteWork).toHaveBeenCalledTimes(2));
        expect(deleteWork).toHaveBeenLastCalledWith('w-recipes', {
            delete_data_repository: true,
            delete_markdown_repository: false,
            delete_website_repository: false,
        });
    });

    it('says in the toast which repository stays on GitHub', async () => {
        vi.mocked(deleteWork).mockResolvedValue({
            success: true,
            message: 'Work deleted',
            keptRepositoriesNote: 'marie-kitchen/recipes-data stays on GitHub',
        } as never);

        await deleteRecipes();

        expect(toast.success).toHaveBeenCalledWith(
            'Work deleted',
            expect.objectContaining({ description: 'marie-kitchen/recipes-data stays on GitHub' }),
        );
    });

    it('keeps the plain toast when nothing stays', async () => {
        vi.mocked(deleteWork).mockResolvedValue({
            success: true,
            message: 'Work deleted',
        } as never);

        await deleteRecipes();

        expect(toast.success).toHaveBeenCalledWith('Work deleted');
    });

    it.each([
        ['tells the Work menu that the Work is gone', false, 1],
        ['keeps a Work in the menu while its app is still being removed', true, 0],
    ])('%s', async (_case, deleting, times) => {
        vi.mocked(deleteWork).mockResolvedValue({ success: true, deleting } as never);
        const heardGone = vi.fn();
        const stopHearing = onWorkGone(heardGone);

        await deleteRecipes();

        await waitFor(() => expect(toast.success).toHaveBeenCalled());
        stopHearing();
        expect(heardGone).toHaveBeenCalledTimes(times);
    });
});

/**
 * APW-01 T39 — the App Work dialog (plan §5.2 `:747-750`, ACC-NEG-07).
 *
 * The two boxes the acceptance case names, unticked by default, and the rule that
 * neither field is sent until its own typed confirmation matches.
 */
describe('DeleteComponent — an App Work (APW-01 T39)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(deleteWork).mockResolvedValue({ success: true } as never);
        vi.mocked(getAppDeleteTarget).mockResolvedValue({ success: true, target: 'your-cluster' });
        // APW-06 T59 (7e53baced) — no Deployment running, so the delete stays available.
        vi.mocked(getAppDeletionPreview).mockResolvedValue({
            success: true,
            preview: makePreview(),
        });
    });

    /** Open the dialog and wait for the app-target and deletion-preview reads to settle. */
    async function openAppDialog(work: Work): Promise<void> {
        render(<DeleteComponent work={work} />);
        await openDeleteDialog();
        await waitFor(() => expect(getAppDeleteTarget).toHaveBeenCalledWith('w-app'));
        await waitFor(() => expect(getAppDeletionPreview).toHaveBeenCalledWith('w-app'));
    }

    it('offers **Also delete stored data** and the fork box, and no generated-repository box', async () => {
        await openAppDialog(makeAppWork());

        await screen.findByText('deleteAppStoredData');
        for (const label of APP_CHECKBOXES) {
            expect(screen.getByText(label)).toBeInTheDocument();
        }
        for (const label of REPOSITORY_CHECKBOXES) {
            expect(screen.queryByText(label)).not.toBeInTheDocument();
        }
    });

    it('hides the stored-data box when the deploy target is none', async () => {
        vi.mocked(getAppDeleteTarget).mockResolvedValue({ success: true, target: 'none' });
        vi.mocked(getAppDeletionPreview).mockResolvedValue({
            success: true,
            preview: makePreview({
                target: 'none',
                deployed: false,
                removes: [],
                keeps: [],
                destroysWithData: [],
            }),
        });

        await openAppDialog(makeAppWork());

        await waitFor(() =>
            expect(screen.queryByText('deleteAppStoredData')).not.toBeInTheDocument(),
        );
    });

    it('hides the stored-data box when GET app-target answers 404 (APW-06 not merged)', async () => {
        // The action reports the `404` as `none`; the dialog must not offer a
        // stored-data choice for a Work that deploys nowhere.
        vi.mocked(getAppDeleteTarget).mockResolvedValue({ success: true, target: 'none' });
        vi.mocked(getAppDeletionPreview).mockResolvedValue({ success: false, error: 'not found' });

        await openAppDialog(makeAppWork({ relation: 'link', createdByThisWork: false }));

        await waitFor(() =>
            expect(screen.queryByText('deleteAppStoredData')).not.toBeInTheDocument(),
        );
        // ... and the link itself is announced as never deleted, with no box for it.
        expect(screen.getByText('deleteAppLinkNote')).toBeInTheDocument();
        expect(screen.queryByText('deleteAppFork')).not.toBeInTheDocument();
    });

    it('shows no fork box for a repository this Work did not create', async () => {
        await openAppDialog(makeAppWork({ relation: 'fork', createdByThisWork: false }));

        await screen.findByText('deleteAppRepositoryNotOurs');
        expect(screen.queryByText('deleteAppFork')).not.toBeInTheDocument();
        expect(screen.queryByText('deleteAppPrivateCopy')).not.toBeInTheDocument();
    });

    it('labels a private copy as a private copy', async () => {
        await openAppDialog(makeAppWork({ relation: 'private-copy' }));

        await screen.findByText('deleteAppPrivateCopy');
        expect(screen.queryByText('deleteAppFork')).not.toBeInTheDocument();
    });

    it('sends delete_stored_data + confirm_slug only once the typed slug matches, and never delete_data_repository', async () => {
        await openAppDialog(makeAppWork());
        await screen.findByText('deleteAppStoredData');

        // Tick the box, type the wrong slug, confirm the Work name, delete.
        fireEvent.click(screen.getByText('deleteAppStoredData'));
        fireEvent.change(screen.getByPlaceholderText('cal-diy'), {
            target: { value: 'not-the-slug' },
        });
        confirmWorkName('Cal.diy');
        fireEvent.click(screen.getByText('deleteConfirmButton'));

        await waitFor(() => expect(deleteWork).toHaveBeenCalledTimes(1));
        expect(deleteWork).toHaveBeenLastCalledWith('w-app', {});
        expect(vi.mocked(deleteWork).mock.calls[0][1]).not.toHaveProperty('delete_data_repository');

        // Now type it exactly: both fields go, and still no repository flag.
        fireEvent.change(screen.getByPlaceholderText('cal-diy'), {
            target: { value: 'cal-diy' },
        });
        fireEvent.click(screen.getByText('deleteConfirmButton'));

        await waitFor(() =>
            expect(deleteWork).toHaveBeenLastCalledWith('w-app', {
                delete_stored_data: true,
                confirm_slug: 'cal-diy',
            }),
        );
    });

    it('sends delete_data_repository only once the fork box is ticked and the full name typed', async () => {
        await openAppDialog(makeAppWork());
        await screen.findByText('deleteAppFork');

        fireEvent.click(screen.getByText('deleteAppFork'));
        fireEvent.change(screen.getByPlaceholderText('apw-e2e-user/cal-diy'), {
            target: { value: 'apw-e2e-user/cal-diy' },
        });
        confirmWorkName('Cal.diy');
        fireEvent.click(screen.getByText('deleteConfirmButton'));

        await waitFor(() =>
            expect(deleteWork).toHaveBeenLastCalledWith('w-app', {
                delete_data_repository: true,
            }),
        );
    });

    it('sends nothing at all when both boxes are left unticked (the default)', async () => {
        await openAppDialog(makeAppWork());
        await screen.findByText('deleteAppStoredData');

        confirmWorkName('Cal.diy');
        fireEvent.click(screen.getByText('deleteConfirmButton'));

        await waitFor(() => expect(deleteWork).toHaveBeenCalledWith('w-app', {}));
    });

    // APW-06 T59 (7e53baced) — the deletion preview the dialog reads when it opens.
    it('lists what the delete removes and keeps, from the deletion preview', async () => {
        await openAppDialog(makeAppWork());

        expect(await screen.findByTestId('app-delete-preview-removes')).toHaveTextContent(
            'deleteAppPreviewComponent',
        );
        expect(screen.getByText('deleteAppPreviewKeeps')).toBeInTheDocument();
        expect(screen.getByTestId('app-delete-preview-keeps')).toHaveTextContent(
            'Postgres data (PersistentVolumeClaim)',
        );
        expect(screen.queryByText('deleteAppPreviewDestroysWithData')).not.toBeInTheDocument();
    });

    it('names the stored data as deleted once the stored-data box is ticked and the slug typed', async () => {
        await openAppDialog(makeAppWork());
        await screen.findByText('deleteAppStoredData');

        fireEvent.click(screen.getByText('deleteAppStoredData'));
        fireEvent.change(screen.getByPlaceholderText('cal-diy'), {
            target: { value: 'cal-diy' },
        });

        expect(await screen.findByText('deleteAppPreviewDestroysWithData')).toBeInTheDocument();
        expect(screen.queryByText('deleteAppPreviewKeeps')).not.toBeInTheDocument();
    });

    it('disables the delete while a Deployment is running, even with the name typed', async () => {
        vi.mocked(getAppDeletionPreview).mockResolvedValue({
            success: true,
            preview: makePreview({ deployInProgress: true }),
        });

        await openAppDialog(makeAppWork());
        await screen.findByTestId('app-delete-preview-deploying');
        confirmWorkName('Cal.diy');

        expect(screen.getByText('deleteConfirmButton').closest('button')).toBeDisabled();
        fireEvent.click(screen.getByText('deleteConfirmButton'));
        expect(deleteWork).not.toHaveBeenCalled();
    });

    it('says the preview is unavailable when it cannot be read, and still allows the delete', async () => {
        vi.mocked(getAppDeletionPreview).mockResolvedValue({
            success: false,
            error: 'unreachable',
        });

        await openAppDialog(makeAppWork());
        expect(await screen.findByText('deleteAppPreviewUnavailable')).toBeInTheDocument();

        confirmWorkName('Cal.diy');
        fireEvent.click(screen.getByText('deleteConfirmButton'));
        await waitFor(() => expect(deleteWork).toHaveBeenCalledWith('w-app', {}));
    });

    it('takes the place and the stored-data box from the preview when the target read fails', async () => {
        vi.mocked(getAppDeleteTarget).mockResolvedValue({ success: false, error: 'unreachable' });

        await openAppDialog(makeAppWork());

        expect(await screen.findByText('deleteAppWorkloadsNote')).toBeInTheDocument();
        expect(screen.getByText('deleteAppStoredData')).toBeInTheDocument();
        expect(screen.queryByTestId('app-delete-target-unreadable')).not.toBeInTheDocument();
        expect(translate).not.toHaveBeenCalledWith('deleteAppPreviewRemoves', {
            target: 'deleteAppTargetNone',
        });
        expect(translate).toHaveBeenCalledWith('deleteAppPreviewRemoves', {
            target: 'deleteAppTargetYourCluster',
        });
    });

    it('uses the target read when the preview could not read the runtime state', async () => {
        vi.mocked(getAppDeletionPreview).mockResolvedValue({
            success: true,
            preview: makePreview({
                target: 'none',
                deployed: false,
                stateUnreadable: true,
                removes: [],
                keeps: [],
                destroysWithData: [],
            }),
        });

        await openAppDialog(makeAppWork());

        expect(await screen.findByText('deleteAppStoredData')).toBeInTheDocument();
        expect(screen.queryByTestId('app-delete-target-unreadable')).not.toBeInTheDocument();
    });

    it('says the place could not be read when both reads fail, and reads again on the next opening', async () => {
        vi.mocked(getAppDeleteTarget).mockResolvedValueOnce({ success: false, error: 'down' });
        vi.mocked(getAppDeletionPreview).mockResolvedValueOnce({ success: false, error: 'down' });

        await openAppDialog(makeAppWork());

        expect(await screen.findByTestId('app-delete-target-unreadable')).toBeInTheDocument();
        expect(screen.queryByText('deleteAppStoredData')).not.toBeInTheDocument();
        expect(screen.queryByText('deleteAppWorkloadsNote')).not.toBeInTheDocument();

        fireEvent.click(screen.getByText('cancel'));
        await waitFor(() => expect(screen.queryByText('confirmWorkName')).not.toBeInTheDocument());
        await openDeleteDialog();

        expect(await screen.findByText('deleteAppStoredData')).toBeInTheDocument();
        expect(screen.queryByTestId('app-delete-target-unreadable')).not.toBeInTheDocument();
    });

    it('still offers the stored-data choice when the request for the preview itself breaks off', async () => {
        vi.mocked(getAppDeletionPreview).mockRejectedValue(new Error('Failed to fetch'));

        await openAppDialog(makeAppWork());

        expect(await screen.findByText('deleteAppStoredData')).toBeInTheDocument();
        expect(screen.getByText('deleteAppPreviewUnavailable')).toBeInTheDocument();
        expect(screen.queryByText('deleteAppPreviewLoading')).not.toBeInTheDocument();
    });

    it('says the place could not be read when both requests break off', async () => {
        vi.mocked(getAppDeleteTarget).mockRejectedValue(new Error('Failed to fetch'));
        vi.mocked(getAppDeletionPreview).mockRejectedValue(new Error('Failed to fetch'));

        await openAppDialog(makeAppWork());

        expect(await screen.findByTestId('app-delete-target-unreadable')).toBeInTheDocument();
        expect(screen.queryByText('deleteAppStoredData')).not.toBeInTheDocument();
    });

    it('offers no stored-data choice before it knows whether a removal already recorded one', async () => {
        let answer: (value: {
            success: boolean;
            preview: AppDeletionPreviewResponse;
        }) => void = () => undefined;
        vi.mocked(getAppDeletionPreview).mockReturnValue(
            new Promise((resolve) => {
                answer = resolve;
            }),
        );

        await openAppDialog(makeAppWork());
        await waitFor(() => expect(getAppDeleteTarget).toHaveBeenCalled());
        await act(async () => undefined);
        expect(screen.queryByText('deleteAppStoredData')).not.toBeInTheDocument();

        await act(async () => answer({ success: true, preview: makePreview() }));
        expect(await screen.findByText('deleteAppStoredData')).toBeInTheDocument();
    });

    it.each([
        { deleteStoredData: true, line: 'deleteAppStoredDataRecordedDelete' },
        { deleteStoredData: false, line: 'deleteAppStoredDataRecordedKeep' },
    ])(
        'shows the recorded stored-data choice, locked, while a removal runs ($deleteStoredData)',
        async ({ deleteStoredData, line }) => {
            vi.mocked(getAppDeletionPreview).mockResolvedValue({
                success: true,
                preview: makePreview({ deleting: true, deleteStoredData }),
            });

            await openAppDialog(makeAppWork());

            expect(await screen.findByTestId('app-delete-stored-data-recorded')).toHaveTextContent(
                line,
            );
            // "Kept unless you choose otherwise" would contradict a choice already made.
            expect(screen.queryByText('deleteAppWorkloadsNote')).not.toBeInTheDocument();
            const box = screen.getByLabelText(/^deleteAppStoredData/) as HTMLInputElement;
            expect(box.disabled).toBe(true);
            expect(box.checked).toBe(deleteStoredData);

            confirmWorkName('Cal.diy');
            fireEvent.click(screen.getByText('deleteConfirmButton'));
            await waitFor(() => expect(deleteWork).toHaveBeenCalledWith('w-app', {}));
        },
    );
});
