import { Suspense } from 'react';
import type { Metadata } from 'next';
import { Bot } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { listAstTemplates } from '@/lib/api/agent-templates';
import { agentsAPI } from '@/lib/api/agents';
import { ReadyMadeAgents, ReadyMadeAgentsSkeleton } from '@/components/agents/ReadyMadeAgents';
import { AstTemplatesBrowser } from '@/components/templates/AstTemplatesBrowser';
import { TextArrow } from '@/components/ui/text-arrow';

const SECTION_TITLE_CLASS = 'text-base font-semibold text-text dark:text-text-dark';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.agentsPage.templatesPage');
    return { title: t('title') };
}

/**
 * Agents/Skills/Tasks PR #1017 — Phase 18.6 (scaffold).
 *
 * Templates browser for Agents. Catalog is currently the
 * hand-curated fallback in `lib/api/agent-templates.ts`; switches
 * to the unified Workshop Templates catalog (ADR-010) when that
 * surface lands on develop.
 *
 * Above it: the Agents the platform brings along, created in one click.
 */
export default async function AgentTemplatesPage() {
    const t = await getTranslations('dashboard.agentsPage.templatesPage');
    const tReadyMade = await getTranslations('dashboard.agentsPage.readyMade');
    const entries = await listAstTemplates('agent');
    return (
        <div className="w-full space-y-5">
            <Link
                href={ROUTES.DASHBOARD_AGENTS}
                className="text-xs text-text-muted hover:text-text"
            >
                <TextArrow to="back" /> {t('back')}
            </Link>
            <div className="flex items-start gap-3">
                <div className="shrink-0 w-9 h-9 rounded-lg bg-info/10 border border-info/20 flex items-center justify-center">
                    <Bot className="w-4 h-4 text-info" />
                </div>
                <div>
                    <h1 className="text-2xl font-semibold text-text dark:text-text-dark">
                        {t('title')}
                    </h1>
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark mt-1 max-w-2xl">
                        {t('description')}
                    </p>
                </div>
            </div>
            <section aria-labelledby="ready-made-agents-title" className="space-y-3">
                <div>
                    <h2 id="ready-made-agents-title" className={SECTION_TITLE_CLASS}>
                        {tReadyMade('title')}
                    </h2>
                    <p className="mt-1 max-w-2xl text-sm text-text-secondary dark:text-text-secondary-dark">
                        {tReadyMade('description')}
                    </p>
                </div>
                <Suspense fallback={<ReadyMadeAgentsSkeleton />}>
                    <ReadyMadeAgentsList />
                </Suspense>
            </section>
            <section aria-labelledby="more-agent-templates-title" className="space-y-3">
                <h2 id="more-agent-templates-title" className={SECTION_TITLE_CLASS}>
                    {tReadyMade('moreTemplates')}
                </h2>
                <AstTemplatesBrowser entity="agent" entries={entries} />
            </section>
        </div>
    );
}

/** Read on its own, so that the rest of the page never waits for it. */
async function ReadyMadeAgentsList() {
    const templates = await agentsAPI
        .listTemplates()
        .then((answer) => answer.data)
        .catch(() => null);
    return <ReadyMadeAgents templates={templates} />;
}
