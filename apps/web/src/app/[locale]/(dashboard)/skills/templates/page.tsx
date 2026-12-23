import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Sparkles } from 'lucide-react';
import { TextArrow } from '@/components/ui/text-arrow';
import { Link } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { listAstTemplates } from '@/lib/api/agent-templates';
import { AstTemplatesBrowser } from '@/components/templates/AstTemplatesBrowser';

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('dashboard.skillsPage.templatesPage');
    return { title: t('title') };
}

/**
 * Agents/Skills/Tasks PR #1017 — Phase 18.6 (scaffold).
 *
 * Templates browser for Skills. Catalog is currently the
 * hand-curated fallback; switches to the unified Workshop
 * Templates catalog (ADR-010) when that surface lands.
 */
export default async function SkillTemplatesPage() {
    const t = await getTranslations('dashboard.skillsPage');
    const entries = await listAstTemplates('skill');
    return (
        <div className="w-full space-y-5">
            {/* Navigation consolidation: the Skills catalog is a block on the
                Agents tab now — `/skills` only redirects there. */}
            <Link
                href={ROUTES.DASHBOARD_AGENTS_SKILLS}
                className="text-xs text-text-muted hover:text-text"
            >
                <span aria-hidden>
                    <TextArrow to="back" />
                </span>{' '}
                {t('title')}
            </Link>
            <div className="flex items-start gap-3">
                <div className="shrink-0 w-9 h-9 rounded-lg bg-success/10 border border-success/20 flex items-center justify-center">
                    <Sparkles className="w-4 h-4 text-success" />
                </div>
                <div>
                    <h1 className="text-2xl font-semibold text-text dark:text-text-dark">
                        {t('templatesPage.title')}
                    </h1>
                    <p className="text-sm text-text-secondary dark:text-text-secondary-dark mt-1 max-w-2xl">
                        {t('templatesPage.description')}
                    </p>
                </div>
            </div>
            <AstTemplatesBrowser entity="skill" entries={entries} />
        </div>
    );
}
