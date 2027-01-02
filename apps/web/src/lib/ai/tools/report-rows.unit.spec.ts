import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localeMessages } from '@/lib/__tests__/locale-messages';
import type { CanvasArtifact } from '@/components/ai/canvas/types';
import type { ReportPath, ReportRows } from './report-rows';

vi.mock('server-only', () => ({}));

const callApi = vi.hoisted(() => vi.fn());
vi.mock('./generated/api-call', () => ({ callApi }));
vi.mock('next-intl/server', () => ({
    getMessages: async ({ locale }: { locale: string }) => localeMessages(locale),
}));

import { buildReportTools, REPORT_IDS } from './reports';

const createdAt = '2026-12-02T09:00:00.000Z';

/** The facts the reports use, one row of each list. The types are the answers of the API. */
const ROWS: { [P in ReportPath]: Partial<ReportRows[P]> } = {
    '/api/tasks': { title: 'Plan', status: 'todo', priority: 'p1', workId: 'w-1', createdAt },
    '/api/agents': {
        name: 'Scout',
        status: 'active',
        scope: 'work',
        aiProviderId: null,
        modelId: 'gpt-5',
        createdAt,
    },
    '/api/me/missions': { title: 'Grow', status: 'active', createdAt },
    '/api/me/work-proposals': { title: 'Idea', status: 'pending', generatedAt: createdAt },
    '/api/works': {
        name: 'Guide',
        status: 'active',
        domainType: 'software',
        deployProvider: 'vercel',
        websiteTemplateId: 'classic',
    },
    '/api/skills': { title: 'Write', ownerType: 'tenant', cardState: 'missing_requirements' },
    '/api/skills/catalog': { title: 'Write', tags: ['writing', 'seo'] },
    '/api/notifications': { type: 'info', category: 'generation', isRead: false, createdAt },
    '/api/notification-channels': { pluginId: 'slack-channel', disabledAt: null },
    '/api/webhooks': { status: 'disabled' },
    '/api/webhooks/deliveries': { status: 'delivered', createdAt },
    '/api/plugins': { name: 'Search', category: 'search', enabled: true },
    '/api/organizations': { displayName: 'Garden', registrationStatus: 'registered', createdAt },
    '/api/templates': { name: 'Classic', sourceType: 'built_in' },
    '/api/conversations': { title: 'Hello', createdAt },
    '/api/activity-log': { actionType: 'work_created', status: 'completed', createdAt },
    '/api/auth/api-keys': { name: 'CI' },
    '/api/email/addresses': { direction: 'both', verified: true },
    '/api/email/messages': { direction: 'inbound', status: 'received', createdAt },
    '/api/works/{workId}/members': { role: 'editor' as never },
    '/api/works/{id}/items': { name: 'Rose', category: 'Flowers' },
    '/api/works/{id}/comparisons': { category: 'Flowers', generated_at: createdAt },
    '/api/works/{id}/kb/documents': { class: 'brand' as never, status: 'active', createdAt },
    '/api/works/{id}/kb/tags': {},
    '/api/deploy/works/{id}/domains': { verified: true },
    '/api/deploy/works/{id}/deployments': { state: 'READY', createdAt },
};

/** Reports that read figures, not a list of rows. `reports.unit.spec.ts` covers them. */
const FIGURES = new Set([
    'work_overview',
    'work_spend_trend',
    'work_spend_by_plugin',
    'work_usage_overview',
    'work_items_per_day',
    'account_spend_overview',
]);

async function run(reportId: string): Promise<{ artifact?: CanvasArtifact; error?: string }> {
    const tools = buildReportTools('de');
    const call = { toolCallId: 'call-1', messages: [] };
    return (await tools.runReport.execute!({ reportId, workId: 'w-1' }, call)) as never;
}

describe('every report over a list', () => {
    beforeEach(() => {
        callApi.mockReset();
        callApi.mockImplementation(async ({ path }: { path: ReportPath }) => ({
            success: true,
            data: [ROWS[path]],
        }));
    });

    it.each(REPORT_IDS.filter((id) => !FIGURES.has(id)))('%s finds its field', async (id) => {
        const { artifact, error } = await run(id);
        expect(error).toBeUndefined();
        expect(JSON.stringify(artifact)).not.toContain('Unbekannt');
    });

    it.each([
        ['notifications_read_state', 'Benachrichtigungen nach Lesestatus', 'Nein'],
        ['notifications_by_category', 'Benachrichtigungen nach Kategorie', 'Generierung'],
        ['webhooks_by_status', 'Webhooks nach Status', 'Deaktiviert'],
        ['channels_by_enabled', 'Benachrichtigungskanäle nach Aktivierung', 'Ja'],
        ['organizations_by_status', 'Organisationen nach Status', 'Registriert'],
        ['skills_by_status', 'Fähigkeiten nach Status', 'Fehlende Voraussetzungen'],
        ['templates_by_type', 'Vorlagen nach Typ', 'Integriert'],
        ['activity_by_type', 'Aktivität nach Typ', 'Work erstellt'],
        ['agents_by_provider', 'Agenten nach KI-Anbieter', 'Standard'],
        ['tasks_by_scope', 'Aufgaben nach Geltungsbereich', 'Work'],
    ])('%s says what it counts', async (id, title, label) => {
        const { artifact } = await run(id);
        expect(artifact).toMatchObject({ title, data: [{ label, count: 1 }] });
    });

    it('count a row once for each of its tags', async () => {
        const { artifact } = await run('skills_catalog_by_tag');
        expect(artifact).toMatchObject({
            data: [
                { label: 'Writing', count: 1 },
                { label: 'Seo', count: 1 },
            ],
        });
    });

    it('counts the templates of a person together and names a Work without one', async () => {
        const works: Partial<ReportRows['/api/works']>[] = [
            { kind: 'directory', websiteTemplateId: 'custom-8f14e45f-ceea-467f-a5c7-3f1a2b4c5d6e' },
            { kind: 'blog', websiteTemplateId: 'custom-3f0c1d52-9a77-4c1e-8f43-2b6d5e7a9c10' },
            { kind: 'website', websiteTemplateId: 'classic' },
            { kind: 'website', websiteTemplateId: undefined },
            { kind: 'app', websiteTemplateId: undefined },
            { kind: 'repo', websiteTemplateId: undefined },
        ];
        callApi.mockResolvedValue({ success: true, data: works });
        const { artifact } = await run('works_by_template');
        expect(artifact).toMatchObject({
            data: [
                { label: 'Benutzerdefiniert', count: 2 },
                { label: 'Classic', count: 1 },
                { label: 'Standard', count: 1 },
                { label: 'Ohne Vorlage', count: 2 },
            ],
        });
    });

    it.each(REPORT_IDS.filter((id) => id.startsWith('ideas_')))(
        '%s asks for the Ideas of every status',
        async (id) => {
            await run(id);
            expect(callApi.mock.calls[0][0].query).toEqual({
                statuses: ['pending', 'queued', 'building', 'accepted', 'dismissed', 'failed'],
            });
        },
    );
});
