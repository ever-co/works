// The extra export and sync toggles wrap on a narrow screen and mirror in right-to-left pages.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { getSyncStatus } from '@/app/actions/account-transfer';
import { DataManagement } from './DataManagement';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
    ),
}));
vi.mock('@/lib/account/account-import.client', () => ({
    applyAccountImport: vi.fn(),
    previewAccountImport: vi.fn(),
}));
vi.mock('@/app/actions/account-transfer', () => ({
    exportAccountData: vi.fn(),
    getSyncStatus: vi.fn(() =>
        Promise.resolve({
            success: true,
            data: { configured: true, hasOAuth: true, repoOwner: 'example', repoName: 'backup' },
        }),
    ),
    configureSyncRepo: vi.fn(),
    pushToGitHub: vi.fn(),
    pullFromGitHub: vi.fn(),
    removeSyncConfig: vi.fn(),
    applyPull: vi.fn(),
}));

afterEach(cleanup);

const PHYSICAL_SPACING = /^-?(?:ml|mr|pl|pr)-/;
const START_MARGIN = /(?:^|\s)-?(?:ms|ml)-/;

function classOf(element: Element): string {
    return element.getAttribute('class') ?? '';
}

/** The utility itself, without variants such as `sm:` or `hover:`. */
function utilityOf(className: string): string {
    const variantEnd = className.lastIndexOf(':');
    return className.slice(variantEnd + 1);
}

function physicalSpacingIn(group: HTMLElement): string[] {
    const classes = [...group.querySelectorAll('*')].flatMap((element) =>
        classOf(element).split(/\s+/),
    );
    return classes.filter((className) => PHYSICAL_SPACING.test(utilityOf(className)));
}

function renderPage() {
    render(
        <NextIntlClientProvider locale="en" messages={localeMessages('en')}>
            <DataManagement />
        </NextIntlClientProvider>,
    );
}

function toggleRow(group: HTMLElement, label: string): HTMLLabelElement {
    const row = within(group).getByLabelText(label).closest('label');
    if (!row) {
        throw new Error(`no label around ${label}`);
    }
    return row;
}

async function findGroup(name: string): Promise<HTMLElement> {
    renderPage();
    return screen.findByRole('group', { name });
}

const TASK_CHAT_NOTE =
    'Chat threads can make this much larger. Turn them on only when you need them.';

describe.each(['Also export', 'Also sync'])('%s toggles', (name) => {
    it('use only inline-start and inline-end spacing, the task chat note included', async () => {
        const group = await findGroup(name);
        fireEvent.click(within(group).getByLabelText('Tasks'));
        fireEvent.click(within(group).getByLabelText('Task chat threads'));

        expect(within(group).getByText(TASK_CHAT_NOTE)).toBeInTheDocument();
        expect(physicalSpacingIn(group)).toEqual([]);
    });

    it('wrap without indenting the top-level toggles, and indent only the task chat', async () => {
        const group = await findGroup(name);

        const agents = toggleRow(group, 'Agents');
        expect(agents.parentElement).toHaveClass('flex', 'flex-wrap');
        for (const label of ['Agents', 'Skills and their bindings', 'Tasks']) {
            expect(classOf(toggleRow(group, label))).not.toMatch(START_MARGIN);
        }
        expect(classOf(toggleRow(group, 'Task chat threads'))).toMatch(START_MARGIN);
    });
});

describe('Data settings blocks', () => {
    it('indent their content and place Disconnect from the inline start', async () => {
        renderPage();
        await screen.findByRole('button', { name: 'Disconnect' });

        expect(physicalSpacingIn(document.body)).toEqual([]);
    });

    it('indent the GitHub connect note from the inline start', async () => {
        vi.mocked(getSyncStatus).mockResolvedValueOnce({
            success: true,
            data: { configured: false, hasOAuth: false },
            error: null,
        });
        renderPage();
        await screen.findByText('Connect GitHub');

        expect(physicalSpacingIn(document.body)).toEqual([]);
    });
});
