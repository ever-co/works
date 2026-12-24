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
                { label: 'Aktuelle Ausgaben', value: '12,50\u00a0$' },
                { label: 'Währung', value: 'usd' },
                { label: 'NewFigure', value: '1,00\u00a0$' },
            ],
        });
    });

    it('show every figure of an account, with days for a person and without its id', async () => {
        answerWith({
            userId: '3f0c1d52-9a77-4c1e-8f43-2b6d5e7a9c10',
            periodStart: '2026-12-01T00:00:00.000Z',
            periodEnd: '2027-01-01T00:00:00.000Z',
            currentSpendCents: 125050,
            capCents: 500000,
            currency: 'usd',
            percentUsed: 25.01,
            allowOverage: false,
            blocked: false,
        });
        const { artifact } = await run(buildReportTools('de'), 'account_spend_overview');
        expect(artifact).toHaveProperty('stats', [
            { label: 'Beginn des Zeitraums', value: '01.12.2026' },
            { label: 'Ende des Zeitraums', value: '31.12.2026' },
            { label: 'Aktuelle Ausgaben', value: '1.250,50\u00a0$' },
            { label: 'Monatslimit', value: '5.000,00\u00a0$' },
            { label: 'Währung', value: 'usd' },
            { label: 'Verbraucht in Prozent', value: 25 },
        ]);
    });

    it('never write the whole account cap while the spend is below it', async () => {
        answerWith({
            currentSpendCents: 9960,
            capCents: 10000,
            currency: 'usd',
            percentUsed: 99.6,
        });
        const below = await run(buildReportTools('en'), 'account_spend_overview');
        expect(below.artifact).toMatchObject({ stats: [{}, {}, {}, { value: 99 }] });

        answerWith({
            currentSpendCents: 12550,
            capCents: 10000,
            currency: 'usd',
            percentUsed: 125.5,
        });
        const past = await run(buildReportTools('en'), 'account_spend_overview');
        expect(past.artifact).toMatchObject({ stats: [{}, {}, {}, { value: 126 }] });
    });

    it('keep the share of an answer that gives no amounts, rounded', async () => {
        answerWith({ currency: 'usd', percentUsed: 41.6 });
        const { artifact } = await run(buildReportTools('en'), 'account_spend_overview');
        expect(artifact).toMatchObject({ stats: [{}, { value: 42 }] });
    });

    it.each([
        ['en', '$1,250.50', '42%'],
        ['de', '1.250,50\u00a0$', '42\u00a0%'],
        ['tr', '$1.250,50', '%42'],
        ['hi', '$1,250.50', '42%'],
    ])('write the spend and the budget of a Work the way %s does', async (locale, spend, used) => {
        answerWith({
            totalSpendCents: 125050,
            currency: 'usd',
            globalBudget: { percentUsed: 42 },
        });
        const { artifact } = await run(buildReportTools(locale), 'work_usage_overview', 'work-1');
        expect(artifact).toMatchObject({
            stats: [{ value: spend }, {}, {}, { value: used }],
        });
    });

    it('name the currency of an amount that is not in US dollars', async () => {
        answerWith({ totalSpendCents: 1250, currency: 'eur' });
        const work = await run(buildReportTools('en'), 'work_usage_overview', 'work-1');
        expect(work.artifact).toMatchObject({ stats: [{ value: '€12.50' }, {}, {}] });

        answerWith({ currentSpendCents: 1250, currency: 'eur' });
        const account = await run(buildReportTools('en'), 'account_spend_overview');
        expect(account.artifact).toMatchObject({ stats: [{ value: '€12.50' }, { value: 'eur' }] });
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

    it('count by day, oldest first, when the field is a time', async () => {
        answerWith([
            { createdAt: '2026-12-10T09:00:00.000Z' },
            { createdAt: '2026-12-02T17:30:00.000Z' },
            { createdAt: null },
            { createdAt: '2026-12-02T08:00:00.000Z' },
        ]);
        expect((await build(buildReportTools('de'), 'tasks', 'createdAt')).artifact).toMatchObject({
            data: [
                { label: '02.12.2026', count: 2 },
                { label: '10.12.2026', count: 1 },
                { label: 'Unbekannt', count: 1 },
            ],
        });
    });

    it('ask the model for another field instead of showing ids', async () => {
        const tools = buildReportTools('de');
        answerWith([{ workId: '3f0c1d52-9a77-4c1e-8f43-2b6d5e7a9c10' }, { workId: null }]);
        const refused = await build(tools, 'tasks', 'workId');
        expect(refused.artifact).toBeUndefined();
        expect(refused.error).toBe('Anfrage fehlgeschlagen');
        expect(refused.hint).toContain('Group by another field');

        answerWith([{ aiProviderId: 'openrouter' }]);
        const { artifact } = await build(tools, 'agents', 'aiProviderId');
        expect(artifact).toMatchObject({ data: [{ label: 'Openrouter', count: 1 }] });
    });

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
