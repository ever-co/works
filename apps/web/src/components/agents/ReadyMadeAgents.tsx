'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Bot, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
    createReadyMadeAgentAction,
    type CreateReadyMadeAgentResult,
} from '@/app/actions/agent-templates';
import { Button } from '@/components/ui/button';
import { Link, useRouter } from '@/i18n/navigation';
import type { AgentTemplateSummary } from '@/lib/api/agents';
import { ROUTES } from '@/lib/constants';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { isLostAnswer } from '@/lib/lost-answer';

interface Refusal {
    slug: string;
    text: string;
    /** Where the person goes on, when trying again is not enough. */
    wayOut?: { href: string; label: 'seeYourAgents' | 'openLeft' };
}

function wayOutOf(answer: CreateReadyMadeAgentResult): Refusal['wayOut'] {
    if (answer.success) return undefined;
    if (answer.reason === 'nameTaken') {
        return { href: ROUTES.DASHBOARD_AGENTS, label: 'seeYourAgents' };
    }
    if (answer.reason === 'setupLeft') {
        return { href: ROUTES.DASHBOARD_AGENT_SETTINGS(answer.agentId), label: 'openLeft' };
    }
    return undefined;
}

const CARD_CLASS =
    'rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark p-5';
const GRID_CLASS = 'grid grid-cols-1 @md/main:grid-cols-2 @3xl/main:grid-cols-3 gap-4';

/** What the texts describe. A newer ready-made Agent is shown in the API's own words. */
const DESCRIBED_SLUGS = [
    'content-marketer',
    'seo-auditor',
    'lead-researcher',
    'outreach-drafter',
    'social-scheduler',
    'competitive-analyst',
    'workspace-coordinator',
] as const;

function isDescribed(slug: string): slug is (typeof DESCRIBED_SLUGS)[number] {
    return DESCRIBED_SLUGS.some((described) => described === slug);
}

/** The Agents the platform brings along: one click creates one, and its page opens. */
export function ReadyMadeAgents({
    templates,
}: {
    /** `null` = the list could not be read, which is not the same as an empty list. */
    templates: readonly AgentTemplateSummary[] | null;
}) {
    const t = useTranslations('dashboard.agentsPage.readyMade');
    const router = useRouter();
    const answerOf = useAnswerOf();
    const [pickedSlug, setPickedSlug] = useState<string | null>(null);
    const [isCreating, startCreating] = useTransition();
    const [refusal, setRefusal] = useState<Refusal | null>(null);
    const [isRetrying, startRetry] = useTransition();

    const create = (template: AgentTemplateSummary) => {
        setPickedSlug(template.slug);
        setRefusal(null);
        startCreating(async () => {
            const { slug, name } = template;
            const answer = await answerOf(createReadyMadeAgentAction(slug));
            if (isLostAnswer(answer)) {
                setRefusal({ slug, text: answer.error });
                return;
            }
            if (!answer.success) {
                const text = t(answer.reason, { name });
                setRefusal({ slug, text, wayOut: wayOutOf(answer) });
                return;
            }
            toast.success(t('created', { name }));
            // Busy until the new Agent's page is there: a second click would only be refused.
            startCreating(() => router.push(ROUTES.DASHBOARD_AGENT(answer.agentId)));
        });
    };

    if (templates === null) {
        return (
            <div className={CARD_CLASS} role="alert">
                <p className="text-sm text-text dark:text-text-dark">{t('loadFailed')}</p>
                <Button
                    variant="secondary"
                    size="sm"
                    className="mt-3"
                    loading={isRetrying}
                    onClick={() => startRetry(() => router.refresh())}
                >
                    {t('retry')}
                </Button>
            </div>
        );
    }

    if (templates.length === 0) {
        return (
            <p className={`${CARD_CLASS} text-sm text-text-muted dark:text-text-muted-dark`}>
                {t('empty')}
            </p>
        );
    }

    return (
        <ul className={GRID_CLASS} data-testid="ready-made-agents">
            {templates.map((template) => (
                <ReadyMadeAgentCard
                    key={template.slug}
                    template={template}
                    isCreating={isCreating && pickedSlug === template.slug}
                    isDisabled={isCreating}
                    refusal={refusal?.slug === template.slug ? refusal : null}
                    onCreate={() => create(template)}
                />
            ))}
        </ul>
    );
}

function ReadyMadeAgentCard({
    template,
    isCreating,
    isDisabled,
    refusal,
    onCreate,
}: {
    template: AgentTemplateSummary;
    isCreating: boolean;
    isDisabled: boolean;
    refusal: Refusal | null;
    onCreate: () => void;
}) {
    const t = useTranslations('dashboard.agentsPage.readyMade');
    const { slug } = template;
    let title = template.title;
    let description = template.description;
    if (isDescribed(slug)) {
        title = t(`agents.${slug}.title`);
        description = t(`agents.${slug}.description`);
    }

    return (
        <li className={`${CARD_CLASS} flex flex-col`}>
            <div className="flex items-start gap-3">
                <div className="shrink-0 w-9 h-9 rounded-lg bg-concept-agents/10 border border-concept-agents/20 flex items-center justify-center">
                    <Bot className="w-4 h-4 text-concept-agents" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                    <h3
                        dir="auto"
                        className="text-sm font-semibold text-text dark:text-text-dark break-words"
                    >
                        {template.name}
                    </h3>
                    <p
                        dir="auto"
                        className="text-xs text-text-secondary dark:text-text-secondary-dark"
                    >
                        {title}
                    </p>
                </div>
            </div>
            <p
                dir="auto"
                className="mt-2 flex-1 text-xs leading-relaxed text-text-muted dark:text-text-muted-dark"
            >
                {description}
            </p>
            {refusal ? (
                <p className="mt-3 text-xs text-danger" role="alert">
                    {refusal.text}{' '}
                    {refusal.wayOut ? (
                        <Link href={refusal.wayOut.href} className="font-medium underline">
                            {t(refusal.wayOut.label, { name: template.name })}
                        </Link>
                    ) : null}
                </p>
            ) : null}
            <div className="mt-3">
                <Button
                    size="sm"
                    variant="secondary"
                    loading={isCreating}
                    disabled={isDisabled}
                    onClick={onCreate}
                    aria-label={t('createNamed', { name: template.name })}
                    data-testid={`ready-made-create-${template.slug}`}
                >
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                    {t('create')}
                </Button>
            </div>
        </li>
    );
}

/** Holds the room of the cards while the list is on its way. */
export function ReadyMadeAgentsSkeleton() {
    const t = useTranslations('dashboard.agentsPage.readyMade');
    return (
        <div className={GRID_CLASS} role="status">
            <span className="sr-only">{t('loading')}</span>
            {[0, 1, 2].map((position) => (
                <div
                    key={position}
                    className={`${CARD_CLASS} h-40 animate-pulse motion-reduce:animate-none`}
                />
            ))}
        </div>
    );
}
