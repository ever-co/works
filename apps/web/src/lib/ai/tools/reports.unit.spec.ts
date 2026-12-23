import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { CanvasArtifact } from '@/components/ai/canvas/types';

vi.mock('server-only', () => ({}));

const callApi = vi.hoisted(() => vi.fn());
vi.mock('./generated/api-call', () => ({ callApi }));
vi.mock('next-intl/server', () => ({
    getMessages: async ({ locale }: { locale: string }) => localeMessages(locale),
}));

import { buildReportTools } from './reports';

type Tools = ReturnType<typeof buildReportTools>;
type Answer = { artifact?: CanvasArtifact; success?: boolean; error?: string; hint?: string };

const call = { toolCallId: 'call-1', messages: [] };

async function run(tools: Tools, reportId: string, workId?: string): Promise<Answer> {
    return (await tools.runReport.execute!({ reportId, workId }, call)) as Answer;
}

async function build(tools: Tools, source: string, groupBy: string): Promise<Answer> {
    return (await tools.buildReport.execute!({ source, groupBy }, call)) as Answer;
}

function answerWith(data: unknown) {
    callApi.mockResolvedValue({ success: true, data });
}

describe('the report tools', () => {
    beforeEach(() => {
        callApi.mockReset();
    });

    it('answer in the language of the page', async () => {
        answerWith([{ status: 'todo' }]);
        const { artifact } = await run(buildReportTools('de'), 'tasks_by_status');
        expect(artifact?.title).toBe('Aufgaben nach Status');
        expect(artifact).toMatchObject({ data: [{ label: 'Zu tun', count: 1 }] });
    });

    it.each([undefined, 'xx', '../en'])(
        'answer in English when the page says %s',
        async (locale) => {
            answerWith([{ status: 'todo' }]);
            const { artifact } = await run(buildReportTools(locale), 'tasks_by_status');
            expect(artifact?.title).toBe('Tasks by status');
        },
    );

    it('name what each list holds', async () => {
        const tools = buildReportTools('de');
        answerWith([{ createdAt: '2026-12-01T10:00:00Z', enabled: true }]);
        expect((await run(tools, 'plugins_count')).artifact?.title).toBe('Plugins insgesamt');
        expect((await run(tools, 'missions_per_day')).artifact?.title).toBe(
            'Missionen nach Erstellungstag',
        );
        expect((await run(tools, 'webhook_deliveries_per_day')).artifact?.title).toMatch(
            / pro Tag$/,
        );
        expect((await build(tools, 'plugins', 'enabled')).artifact).toMatchObject({
            title: 'Plugins nach Aktivierung',
            data: [{ label: 'Ja', count: 1 }],
        });
    });

    it('translate the figures of an account and leave a new one readable', async () => {
        answerWith({ currentSpendCents: 1250, currency: 'usd', newFigureCents: 100 });
        const { artifact } = await run(buildReportTools('de'), 'account_spend_overview');
        expect(artifact).toMatchObject({
            title: 'Kontoausgaben',
            stats: [
                { label: 'Aktuelle Ausgaben', value: '$12.50' },
                { label: 'Währung', value: 'usd' },
                { label: 'NewFigure', value: '$1.00' },
            ],
        });
    });

    it('write the month of a budget in the language of the page', async () => {
        answerWith({ totalSpendCents: 0, periodStart: '2026-12-01T00:00:00.000Z' });
        const { artifact } = await run(buildReportTools('de'), 'work_usage_overview', 'work-1');
        expect(artifact).toMatchObject({
            stats: expect.arrayContaining([{ label: 'Zeitraum', value: 'Dezember 2026' }]),
        });
    });

    it.each(['priority', 'constructor'])(
        'tell the model which fields a list has when it asks for %s',
        async (field) => {
            answerWith([{ id: 'n-1', userId: 'u-1', isRead: true, category: 'task' }]);
            const answer = await build(buildReportTools('de'), 'notifications', field);
            expect(answer.artifact).toBeUndefined();
            expect(answer.error).toBe('Anfrage fehlgeschlagen');
            expect(answer.hint).toBe(
                `The list has no "${field}". Group by one of: isRead, category.`,
            );
        },
    );

    it('ask for the Work in the language of the page and tell the model what is missing', async () => {
        const tools = buildReportTools('de');
        const answer = await run(tools, 'work_members_by_role');
        expect(answer.error).toBe('Für welches Work soll dieser Bericht sein?');
        expect(answer.hint).toContain('workId');
        expect(await build(tools, 'work_items', 'status')).toEqual(answer);
        expect(callApi).not.toHaveBeenCalled();
    });

    it('say that there is no data, and pass on what the API says', async () => {
        const tools = buildReportTools('de');
        answerWith([]);
        const noData = 'Für diesen Bericht gibt es noch keine Daten.';
        expect((await run(tools, 'activity_per_day')).error).toBe(noData);
        expect((await build(tools, 'tasks', 'status')).error).toBe(noData);
        callApi.mockResolvedValue({ success: false, error: 'Work not found' });
        expect((await run(tools, 'tasks_count')).error).toBe('Work not found');
        callApi.mockResolvedValue({ success: false });
        expect((await run(tools, 'tasks_count')).error).toBe('Anfrage fehlgeschlagen');
    });
});
