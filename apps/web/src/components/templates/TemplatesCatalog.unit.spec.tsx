import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { lostConnection } from '@/lib/__tests__/lost-connection';
import { TemplatesCatalog } from './TemplatesCatalog';

/**
 * On a phone the last of the three buttons ended behind the edge of the page. The buttons move
 * below the search field where both do not fit, and break into two lines where the page is
 * narrower than the three of them.
 */

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/navigation', () => ({ Link: 'a', useRouter: () => ({ refresh: vi.fn() }) }));
const refreshTemplates = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/app/actions/dashboard/templates', () => ({ refreshTemplates }));
vi.mock('./CreateCustomTemplateDialog', () => ({ CreateCustomTemplateDialog: () => null }));

describe('TemplatesCatalog on a phone', () => {
    it('keeps its buttons inside the page', () => {
        render(
            <TemplatesCatalog
                kind="website"
                templates={[]}
                defaultTemplateId={null}
                forkTargets={[]}
                customizationProviders={[]}
                customizationAiProviders={[]}
            />,
        );

        const buttons = screen.getByText('actions.addTemplate').closest('button')?.parentElement;
        const search = screen.getByPlaceholderText('filters.searchPlaceholder');
        expect(buttons).toHaveClass('flex-wrap', 'max-w-full');
        expect(buttons?.parentElement).toHaveClass('flex-wrap');
        expect(search.closest('.flex-1')).toHaveClass('min-w-60');
    });
});

describe('TemplatesCatalog without a template to show', () => {
    function renderEmptyCatalog(loadFailed: boolean) {
        render(
            <TemplatesCatalog
                kind="website"
                templates={[]}
                loadFailed={loadFailed}
                defaultTemplateId={null}
                forkTargets={[]}
                customizationProviders={[]}
                customizationAiProviders={[]}
            />,
        );
    }

    it('says that the templates could not be read, and claims no number and no default', () => {
        renderEmptyCatalog(true);

        expect(screen.getByRole('alert')).toHaveTextContent('templates');
        expect(screen.queryByText('empty.title')).toBeNull();
        expect(screen.queryByText('stats.none')).toBeNull();
        expect(screen.queryByText('0')).toBeNull();
    });

    it('still says that there are none when that is so', () => {
        renderEmptyCatalog(false);

        expect(screen.getByText('empty.title')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('says so when the connection drops during a refresh', async () => {
        refreshTemplates.mockRejectedValue(lostConnection());
        renderEmptyCatalog(false);
        fireEvent.click(screen.getByTitle('actions.refreshTemplates'));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('noAnswer'));
    });
});
