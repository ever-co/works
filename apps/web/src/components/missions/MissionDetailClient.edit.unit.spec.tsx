import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useLocale: () => 'en',
}));

vi.mock('@/i18n/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
    Link: ({
        href,
        children,
        ...rest
    }: {
        href: string;
        children: React.ReactNode;
    } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));

vi.mock('sonner', () => ({
    toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/app/actions/dashboard/missions', () => ({
    pauseMissionAction: vi.fn(),
    resumeMissionAction: vi.fn(),
    completeMissionAction: vi.fn(),
    deleteMissionAction: vi.fn(),
    runMissionNowAction: vi.fn(),
    updateMissionAction: vi.fn(),
    cloneMissionAction: vi.fn(),
    updateMissionDetailsAction: vi.fn(),
}));

vi.mock('@/app/actions/dashboard/work-proposals', () => ({
    dismissProposalAction: vi.fn(),
}));

// The "Team and agents", "Live runs" and "Activity" boxes fetch their own data and have their own specs;
// here they are only placeholders (as in MissionDetailClient.unit.spec.tsx).
vi.mock('./MissionTeamPanel', () => ({
    MissionTeamPanel: () => <div data-testid="mission-team-stub" />,
}));

vi.mock('./MissionSpendHistory', () => ({
    MissionSpendHistory: () => <div data-testid="mission-spend-stub" />,
}));
vi.mock('./MissionLiveRunsPanel', () => ({
    MissionLiveRunsPanel: () => <div data-testid="mission-live-runs-stub" />,
}));

vi.mock('./MissionActivityPanel', () => ({
    MissionActivityPanel: () => <div data-testid="mission-activity-stub" />,
}));

import { MissionDetailClient } from './MissionDetailClient';
import type { Mission } from '@/lib/api/missions';

function mkMission(overrides: Partial<Mission> = {}): Mission {
    return {
        id: 'm1',
        title: 'Cats Business',
        description: 'd',
        type: 'one-shot',
        status: 'active',
        schedule: null,
        autoBuildWorks: false,
        outstandingIdeasCap: null,
        guardrailsOverride: null,
        missionTemplateRepo: null,
        missionRepo: null,
        sourceMissionId: null,
        createdAt: '2026-05-24T00:00:00Z',
        updatedAt: '2026-05-24T00:00:00Z',
        ...overrides,
    };
}

import { MARKDOWN_FIELD_MODE_STORAGE_KEY } from '@/lib/markdown/use-markdown-field-mode';

// These specs type into the Markdown source of `MarkdownField`; the rich
// editor has its own spec (`markdown/MarkdownField.unit.spec.tsx`).
beforeEach(() => window.localStorage.setItem(MARKDOWN_FIELD_MODE_STORAGE_KEY, 'markdown'));

describe('MissionDetailClient — Markdown description and Edit', () => {
    it('renders the description as Markdown, not one plain paragraph', () => {
        render(
            <MissionDetailClient
                mission={mkMission({
                    description:
                        '## Context\n\nWe sell **toys**.\n\n1. Audit `/signup`\n2. Ship it\n\n- [x] tracked',
                })}
                ideas={[]}
            />,
        );
        const description = screen.getByTestId('mission-description');
        expect(description.querySelector('h4')?.textContent).toBe('Context');
        expect(description.querySelector('strong')?.textContent).toBe('toys');
        expect(description.querySelectorAll('ol li')).toHaveLength(2);
        expect(description.querySelector('code')?.textContent).toBe('/signup');
        expect(description.textContent).not.toContain('##');
        expect(description.textContent).not.toContain('**');
    });

    it('offers Edit in the header actions and opens the editor with the current values', async () => {
        render(
            <MissionDetailClient
                mission={mkMission({ description: 'Sell **toys**' })}
                ideas={[]}
            />,
        );
        const edit = screen.getByTestId('mission-edit-button');
        expect(edit.textContent).toContain('actions.edit');
        expect(screen.queryByTestId('mission-edit-title')).toBeNull();

        fireEvent.click(edit);

        const title = (await screen.findByTestId('mission-edit-title')) as HTMLInputElement;
        expect(title.value).toBe('Cats Business');
        expect(
            (screen.getByTestId('mission-edit-description-textarea') as HTMLTextAreaElement).value,
        ).toBe('Sell **toys**');
    });

    it('hides Edit from a viewer who may not change the Mission', () => {
        render(<MissionDetailClient mission={mkMission()} ideas={[]} canEdit={false} />);
        expect(screen.queryByTestId('mission-edit-button')).toBeNull();
    });

    it('shows a viewer the settings as they are, without a button the API would refuse', () => {
        render(<MissionDetailClient mission={mkMission()} ideas={[]} canEdit={false} />);

        const autoBuild = screen.getByLabelText('fields.autoBuildWorks');
        expect(autoBuild.closest('fieldset')?.disabled).toBe(true);
        for (const action of ['saveSettings', 'runNow', 'pause', 'complete', 'clone', 'delete']) {
            expect(screen.queryByText(`actions.${action}`)).toBeNull();
        }
    });

    it('offers the cap per run only to a person who may change the Mission', () => {
        const { unmount } = render(<MissionDetailClient mission={mkMission()} ideas={[]} />);
        expect(screen.getByTestId('mission-guardrails-edit')).toBeTruthy();
        unmount();

        render(<MissionDetailClient mission={mkMission()} ideas={[]} canEdit={false} />);
        expect(screen.queryByTestId('mission-guardrails-edit')).toBeNull();
    });
});
