import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ImportPreview } from '@/lib/api/account-transfer.types';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: Record<string, unknown>) => {
        if (values === undefined) {
            return key;
        }
        return `${key} ${JSON.stringify(values)}`;
    },
}));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/actions/account-transfer', () => ({ applyPull: vi.fn() }));
vi.mock('@/lib/account/account-import.client', () => ({
    applyAccountImport: vi.fn(),
    previewAccountImport: vi.fn(),
}));

import { ImportFlow } from './ImportFlow';

function preview(overrides: Partial<ImportPreview>): ImportPreview {
    return {
        valid: true,
        errors: [],
        version: 2,
        includesSecrets: false,
        hasMaskedSecrets: false,
        profile: { username: 'nadia-old', email: 'nadia@example.com' },
        workCount: 2,
        totalItemCount: 4,
        userPluginCount: 0,
        conflicts: [],
        missingPlugins: [],
        ...overrides,
    };
}

const twoNewWorks = preview({
    repositoriesToCreate: [
        { slug: 'recipes', repository: 'nadia/recipes-data' },
        { slug: 'garden', repository: 'nadia/garden-data' },
    ],
});

const recipesInUse = preview({
    conflicts: [{ slug: 'recipes', existingName: 'Recipes', incomingName: 'Recipes' }],
    repositoriesToCreate: [
        { slug: 'recipes', repository: 'nadia/recipes-imported-data', onStrategy: 'rename' },
    ],
});

describe('ImportFlow summary of the repositories the import creates', () => {
    it('says before "Apply Import" how many private repositories it creates, and where', () => {
        render(<ImportFlow onClose={vi.fn()} initialPreview={twoNewWorks} />);

        expect(
            screen.getByText('repositoriesWillBeCreated {"count":2,"account":"nadia"}'),
        ).toBeInTheDocument();
    });

    it('follows the answer chosen for a short name in use', () => {
        render(<ImportFlow onClose={vi.fn()} initialPreview={recipesInUse} />);
        const sentence = 'repositoriesWillBeCreated {"count":1,"account":"nadia"}';
        expect(screen.queryByText(sentence)).not.toBeInTheDocument();

        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'rename' } });
        expect(screen.getByText(sentence)).toBeInTheDocument();

        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'overwrite' } });
        expect(screen.queryByText(sentence)).not.toBeInTheDocument();
    });

    it('says nothing when the import creates none', () => {
        render(<ImportFlow onClose={vi.fn()} initialPreview={preview({})} />);

        expect(screen.queryByText(/repositoriesWillBeCreated/)).not.toBeInTheDocument();
        expect(screen.queryByText(/contentWaitsForGitAccount/)).not.toBeInTheDocument();
    });

    it('says that the content stays out until a Git account is connected', () => {
        render(
            <ImportFlow
                onClose={vi.fn()}
                initialPreview={preview({ worksWithoutGitAccount: ['recipes', 'garden'] })}
            />,
        );

        expect(screen.getByText('contentWaitsForGitAccount {"count":2}')).toBeInTheDocument();
    });

    it('shows the same sentence before a pull is applied', () => {
        render(<ImportFlow onClose={vi.fn()} initialPreview={twoNewWorks} isPullMode />);

        expect(
            screen.getByText('repositoriesWillBeCreated {"count":2,"account":"nadia"}'),
        ).toBeInTheDocument();
    });
});
