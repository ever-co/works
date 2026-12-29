import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ActivityLogEntry } from '@/lib/api/activity-log';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import { ActivityTable } from './ActivityTable';

vi.mock('@/i18n/navigation', () => ({ Link: 'a' }));
vi.mock('@/components/works/detail/shared/TerminalLogViewer', () => ({
    TerminalLogViewer: () => null,
}));
vi.mock('@/components/works/detail/generator/CancelGenerationButton', () => ({
    CancelGenerationButton: () => null,
}));

const ID = '5f0c1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b';

function row(fields: Partial<ActivityLogEntry>): ActivityLogEntry {
    const actionType = fields.actionType ?? 'agent_updated';
    return {
        id: 'a1',
        userId: 'u1',
        actionType,
        action: actionType,
        status: 'completed',
        summary: `agent ${ID} — ${actionType}`,
        details: { resourceType: 'agent', resourceId: ID },
        createdAt: '2026-12-22T09:00:00.000Z',
        updatedAt: '2026-12-22T09:00:00.000Z',
        ...fields,
    };
}

function show(fields: Partial<ActivityLogEntry>, locale = 'en') {
    render(
        <NextIntlClientProvider locale={locale} messages={localeMessages(locale)} timeZone="UTC">
            <ActivityTable activities={[row(fields)]} loading={false} />
        </NextIntlClientProvider>,
    );
    return screen.getByRole('button', { expanded: false });
}

describe('Agent rows of the Activity table', () => {
    it.each([
        ['agent_updated', 'Market Scout: Settings changed'],
        ['agent_exported', 'Market Scout: Exported'],
        ['agent_run_failed', 'Market Scout: Run failed'],
        ['agent_deleted', 'Market Scout: Deleted'],
    ])('names the Agent in an old %s row', (actionType, sentence) => {
        const shown = show({ actionType, agentName: 'Market Scout' });
        expect(shown).toHaveTextContent(sentence);
        expect(shown).not.toHaveTextContent(ID);
    });

    it('says it in the page language', () => {
        const shown = show({ agentName: 'Market Scout' }, 'de');
        expect(shown).toHaveTextContent('Market Scout: Einstellungen geändert');
    });

    it('says "An Agent" when the name is no longer known', () => {
        expect(show({})).toHaveTextContent('An Agent: Settings changed');
    });

    it('names the file a person edited', () => {
        const shown = show({
            actionType: 'agent_file_edited',
            summary: 'Edited SOUL.md for agent market-scout',
            details: { agentId: ID, name: 'SOUL.md' },
            agentName: 'Market Scout',
        });
        expect(shown).toHaveTextContent('Market Scout: SOUL.md edited');
    });

    it('keeps the summary of a type it does not know', () => {
        const shown = show({
            actionType: 'agent_computer_controlled',
            summary: "Took control of the agent's computer for about 4 min (released)",
        });
        expect(shown).toHaveTextContent("Took control of the agent's computer for about 4 min");
    });
});

describe('Rows of other records', () => {
    it.each<[string, Partial<ActivityLogEntry>, string]>([
        [
            'an old Skill row',
            {
                actionType: 'skill_installed',
                summary: `Skill ${ID} — skill_installed`,
                details: { resourceType: 'skill', resourceId: ID },
            },
            'Skill Installed',
        ],
        [
            'a Skill row with its title',
            {
                actionType: 'skill_installed',
                summary: 'Skill SEO basics: installed',
                details: { resourceType: 'skill', resourceId: ID, skillTitle: 'SEO basics' },
            },
            'SEO basics: Skill Installed',
        ],
        [
            'a schedule row',
            {
                actionType: 'schedule_paused',
                summary: `Schedule recurring_task:${ID} — schedule_paused`,
                details: { scheduleId: `recurring_task:${ID}`, ownerName: 'Weekly report' },
            },
            'Weekly report: Schedule Paused',
        ],
        [
            'a connection row, which has its name only in the summary',
            {
                actionType: 'mcp_connection_created',
                summary: 'MCP connection Notes — mcp_connection_created',
                details: {},
            },
            'Notes: MCP Connection Created',
        ],
    ])('says what happened in %s', (_case, fields, sentence) => {
        const shown = show(fields);
        expect(shown).toHaveTextContent(sentence);
        expect(shown).not.toHaveTextContent(ID);
    });

    it('keeps why a schedule did not start', () => {
        const summary = 'Schedule of Travel guide: the plan does not include it';
        const shown = show({
            actionType: 'schedule_executed',
            action: 'schedule.not_started',
            summary,
            details: { scheduleId: `work_schedule:${ID}`, ownerName: 'Travel guide' },
        });
        expect(shown).toHaveTextContent(summary);
    });

    it.each([
        ['schedule_auto_paused', 'Paused T-3 after 3 failures in a row'],
        ['schedule_skipped', 'Skipped T-3: 2 earlier Tasks are still open'],
        ['task_recurrence_fired', 'Created T-14 from the recurring task T-3'],
    ])('keeps what a %s row of a recurring Task says', (actionType, summary) => {
        const shown = show({
            actionType,
            summary,
            details: {
                scheduleId: `recurring_task:${ID}`,
                title: 'Weekly report',
                resourceType: 'task',
                resourceId: ID,
            },
        });
        expect(shown).toHaveTextContent(summary);
    });
});
