'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Sparkles, Trash2 } from 'lucide-react';
import { listAgentSkillsAction } from '@/app/actions/agents';
import { deleteBindingAction } from '@/app/actions/skills';
import { Button } from '@/components/ui/button';
import { AGENT_SCOPE_KEY } from './agent-card.shared';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';
import { isLostAnswer } from '@/lib/lost-answer';

interface BoundSkill {
    bindingId: string;
    priority: number;
    targetType: string;
    skill: { id: string; slug: string; title: string; version: string };
}

interface Props {
    agentId: string;
    initial: { data: BoundSkill[] };
}

function isScope(targetType: string): targetType is keyof typeof AGENT_SCOPE_KEY {
    return Object.hasOwn(AGENT_SCOPE_KEY, targetType);
}

export function AgentSkillsClient({ agentId, initial }: Props) {
    const t = useTranslations('dashboard.agentsPage.skillBindings');
    const tCard = useTranslations('dashboard.agentsPage.card');
    const answerOf = useAnswerOf();
    const [rows, setRows] = useState(initial.data);
    const [pending, startTransition] = useTransition();
    const [removingId, setRemovingId] = useState<string | null>(null);

    const removeBinding = (bindingId: string) => {
        setRemovingId(bindingId);
        startTransition(() => {
            void (async () => {
                try {
                    const change = await answerOf(deleteBindingAction(bindingId), {
                        canRepeat: true,
                    });
                    if (isLostAnswer(change)) {
                        toast.error(change.error);
                        return;
                    }
                    const next = await answerOf(listAgentSkillsAction(agentId), {
                        canRepeat: true,
                    });
                    if (isLostAnswer(next)) {
                        toast.error(next.error);
                        return;
                    }
                    setRows(next.data);
                } finally {
                    setRemovingId(null);
                }
            })();
        });
    };

    const targetLabel = (targetType: string): string => {
        if (targetType === 'agent') return t('targetAgent');
        if (isScope(targetType)) return tCard(AGENT_SCOPE_KEY[targetType]);
        return targetType;
    };

    return (
        <div className="p-6 max-w-screen-2xl mx-auto space-y-4">
            <header className="flex items-center justify-between">
                <h2 className="text-sm font-medium text-text dark:text-text-dark">{t('title')}</h2>
                <p className="text-xs text-text-muted dark:text-text-muted-dark">
                    {t('count', { count: rows.length })}
                </p>
            </header>
            <section className="rounded-xl border border-border/60 dark:border-border-dark/60 bg-card dark:bg-card-primary-dark divide-y divide-border/40 dark:divide-border-dark/40">
                {rows.length === 0 ? (
                    <div className="p-6 text-center text-xs text-text-muted dark:text-text-muted-dark">
                        {t('empty')}
                    </div>
                ) : (
                    rows.map((r) => (
                        <article key={r.bindingId} className="p-4 flex items-center gap-3">
                            <Sparkles className="w-4 h-4 text-primary shrink-0" />
                            <div className="min-w-0 flex-1">
                                <div
                                    dir="auto"
                                    className="text-sm text-text dark:text-text-dark truncate"
                                >
                                    {r.skill.title}{' '}
                                    <span className="text-text-muted dark:text-text-muted-dark text-xs font-mono">
                                        {r.skill.slug} · v{r.skill.version}
                                    </span>
                                </div>
                                <div className="mt-0.5 flex items-center gap-3 text-[11px] text-text-muted dark:text-text-muted-dark">
                                    <span>{t('priority', { priority: r.priority })}</span>
                                    <span>
                                        · {t('binding', { target: targetLabel(r.targetType) })}
                                    </span>
                                </div>
                            </div>
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => removeBinding(r.bindingId)}
                                disabled={pending && removingId === r.bindingId}
                                className="text-danger hover:text-danger gap-1.5"
                                title={t('removeTitle')}
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                                {pending && removingId === r.bindingId ? '…' : t('remove')}
                            </Button>
                        </article>
                    ))
                )}
            </section>
        </div>
    );
}
