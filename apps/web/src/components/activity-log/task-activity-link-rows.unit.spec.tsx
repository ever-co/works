import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ActivityLogEntry } from '@/lib/api/activity-log';
import type { WorkspaceScope } from '@/lib/workspace-scope';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import {
    __resetOrganizationsStoreForTests,
    __seedOrganizationsStoreForTests,
} from '@/lib/hooks/use-organizations';
import type { OrganizationResponse } from '@ever-works/contracts/api';
import { ActivityTable } from './ActivityTable';

const page = vi.hoisted(() => ({ scope: { kind: 'personal' } as WorkspaceScope | null }));

vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));
vi.mock('@/lib/hooks/use-workspace-scope', () => ({ useWorkspaceScope: () => page.scope }));
vi.mock('@/components/works/detail/shared/TerminalLogViewer', () => ({
    TerminalLogViewer: () => null,
}));
vi.mock('@/components/works/detail/generator/CancelGenerationButton', () => ({
    CancelGenerationButton: () => null,
}));

const TASK_ID = 'f895f243-8c1d-4b7e-9a51-2d0c6e4b7a10';
const ORGANIZATION_ID = '1a9d7bd0-5e2f-4c1a-9b7d-3f6e8a2c4d10';
const ORGANIZATION = {
    id: ORGANIZATION_ID,
    slug: 'northwind-garden-guides',
} as OrganizationResponse;

function movedTask(organization: { organizationId?: string | null }): ActivityLogEntry {
    return {
        id: 'a1',
        userId: 'u1',
        actionType: 'task_transitioned',
        action: 'task_transitioned',
        status: 'completed',
        summary: `Task ${TASK_ID} — task_transitioned`,
        details: { from: 'todo', to: 'in_progress', resourceType: 'task', resourceId: TASK_ID },
        createdAt: '2026-12-23T09:00:00.000Z',
        updatedAt: '2026-12-23T09:00:00.000Z',
        ...organization,
    };
}

function inGerman(activity: ActivityLogEntry) {
    render(
        <NextIntlClientProvider locale="de" messages={localeMessages('de')} timeZone="UTC">
            <ActivityTable activities={[activity]} loading={false} />
        </NextIntlClientProvider>,
    );
    const rows = screen.getAllByRole('button').filter((element) => element.tagName === 'TR');
    expect(rows).toHaveLength(1);
    return rows[0];
}

beforeEach(() => {
    page.scope = { kind: 'personal' };
    __seedOrganizationsStoreForTests({ data: [ORGANIZATION], isLoading: false, error: null });
});

afterEach(() => {
    __resetOrganizationsStoreForTests();
});

describe('The Task name of an Activity row opens the Task in its own workspace', () => {
    it("opens a Task of an Organization at that Organization's address from the personal page", () => {
        const row = inGerman(movedTask({ organizationId: ORGANIZATION_ID }));

        expect(within(row).getByText('Eine Aufgabe').closest('a')).toHaveAttribute(
            'href',
            `/org/northwind-garden-guides/tasks/${TASK_ID}`,
        );
    });

    it('opens a personal Task from the personal page', () => {
        const row = inGerman(movedTask({ organizationId: null }));

        expect(within(row).getByText('Eine Aufgabe').closest('a')).toHaveAttribute(
            'href',
            `/tasks/${TASK_ID}`,
        );
    });

    it("names a personal Task without a link on an Organization's page", () => {
        page.scope = { kind: 'organization', slug: 'northwind-garden-guides' };

        const row = inGerman(movedTask({ organizationId: null }));

        expect(row).toHaveTextContent('Eine Aufgabe: Verschoben von Zu tun nach In Bearbeitung');
        expect(within(row).getByText('Eine Aufgabe').closest('a')).toBeNull();
    });

    it('names the Task without a link when the row does not say its Organization', () => {
        const row = inGerman(movedTask({}));

        expect(row).toHaveTextContent('Eine Aufgabe: Verschoben von Zu tun nach In Bearbeitung');
        expect(within(row).getByText('Eine Aufgabe').closest('a')).toBeNull();
    });
});
