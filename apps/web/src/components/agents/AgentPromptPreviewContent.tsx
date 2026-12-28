'use client';

import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import type {
    AgentPromptPart,
    AgentPromptPreview,
    AgentPromptSkill,
    AgentPromptSkillStatus,
} from '@ever-works/contracts';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/lib/constants';

const TEXTS = 'dashboard.agentsPage.promptPreview';
const MUTED = 'text-xs text-text-muted dark:text-text-muted-dark';
const WARNING = 'text-xs text-amber-700 dark:text-amber-400';

const SKILL_STATUS_KEY = {
    included: 'skills.included',
    'no-room': 'skills.noRoom',
    'no-tools': 'skills.noTools',
} as const satisfies Record<AgentPromptSkillStatus, string>;

interface Props {
    /** `null` while it is built and when that failed. */
    preview: AgentPromptPreview | null;
    isLoading: boolean;
    onRetry: () => void;
}

export function AgentPromptPreviewContent({ preview, isLoading, onRetry }: Props) {
    const t = useTranslations(TEXTS);

    if (isLoading) {
        return (
            <p role="status" className={`flex items-center gap-2 px-4 py-6 sm:px-6 ${MUTED}`}>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {t('loading')}
            </p>
        );
    }
    if (!preview) {
        return (
            <div role="alert" className="space-y-3 px-4 py-6 sm:px-6">
                <p className="text-sm text-text dark:text-text-dark">{t('failed')}</p>
                <Button variant="secondary" size="sm" onClick={onRetry}>
                    {t('retry')}
                </Button>
            </div>
        );
    }
    return (
        <div className="space-y-6 px-4 py-4 sm:px-6">
            <Notice />
            <ModelSection preview={preview} />
            <PartsSection preview={preview} />
            <SkillsSection skills={preview.skills} />
            <ToolsSection tools={preview.tools} />
            <TextSection title={t('text.system')} text={preview.systemMessage} />
            <TextSection title={t('text.user')} text={preview.userMessage} />
        </div>
    );
}

function Notice() {
    const t = useTranslations(TEXTS);
    return (
        <div
            role="note"
            className="rounded-lg border border-card-border bg-surface-secondary/50 px-3 py-2 dark:border-white/9 dark:bg-white/5"
        >
            <p className="text-sm font-medium text-text dark:text-text-dark">{t('nothingSent')}</p>
            <p className={`mt-1 ${MUTED}`}>{t('intro')}</p>
            <p className={`mt-1 ${MUTED}`}>{t('unsaved')}</p>
        </div>
    );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="space-y-2">
            <h3 className="text-sm font-semibold text-text dark:text-text-dark">{title}</h3>
            {children}
        </section>
    );
}

function Row({ label, value, note }: { label: string; value: string; note?: string }) {
    return (
        <li className="py-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 break-words text-text dark:text-text-dark">{label}</span>
                <span className="max-w-[65%] shrink-0 break-words text-end text-xs tabular-nums text-text-secondary dark:text-text-secondary-dark">
                    {value}
                </span>
            </div>
            {note && <p className={WARNING}>{note}</p>}
        </li>
    );
}

function Rows({ children }: { children: ReactNode }) {
    return <ul className="divide-y divide-border dark:divide-border-dark">{children}</ul>;
}

function ModelSection({ preview }: { preview: AgentPromptPreview }) {
    const t = useTranslations(TEXTS);
    const locale = useLocale();
    const { provider, modelId, inputCostUsd } = preview;
    let cost = t('model.costUnknown');
    if (inputCostUsd !== null) {
        cost = t('model.costAbout', { cost: formatCost(inputCostUsd, locale) });
    }

    if (!provider) {
        return (
            <Section title={t('model.title')}>
                <p className={WARNING}>{t('model.none')}</p>
                <Link
                    href={ROUTES.DASHBOARD_PLUGINS}
                    className="text-xs font-medium text-primary hover:underline dark:text-white"
                >
                    {t('model.connect')}
                </Link>
            </Section>
        );
    }
    return (
        <Section title={t('model.title')}>
            <Rows>
                <Row label={t('model.provider')} value={provider.name} />
                <Row label={t('model.model')} value={modelId ?? t('model.providerDefault')} />
                <Row label={t('model.cost')} value={cost} />
            </Rows>
        </Section>
    );
}

function PartsSection({ preview }: { preview: AgentPromptPreview }) {
    const t = useTranslations(TEXTS);
    const { parts, cutFromStart, userTokens, toolTokens, totalTokens, factsAreChosenLater } =
        preview;
    const size = (count: number) => t('size', { count });
    return (
        <Section title={t('parts.title', { count: totalTokens })}>
            {cutFromStart && (
                <p role="note" className={WARNING}>
                    {t('parts.cutFromStart', {
                        before: cutFromStart.originalTokens,
                        after: cutFromStart.maxTokens,
                    })}
                </p>
            )}
            <Rows>
                {parts.map((part) => (
                    <PartRow key={part.name} part={part} />
                ))}
                <Row label={t('parts.message')} value={size(userTokens)} />
                <Row label={t('parts.toolDescriptions')} value={size(toolTokens)} />
            </Rows>
            {factsAreChosenLater && <p className={MUTED}>{t('parts.factsLater')}</p>}
        </Section>
    );
}

function PartRow({ part }: { part: AgentPromptPart }) {
    const t = useTranslations(TEXTS);
    let note: string | undefined;
    if (part.originalTokens !== null) {
        note = t('parts.shortened', { count: part.originalTokens });
    }
    return (
        <Row
            label={t(`parts.names.${part.name}`)}
            value={t('size', { count: part.tokens })}
            note={note}
        />
    );
}

function SkillsSection({ skills }: { skills: AgentPromptSkill[] }) {
    const t = useTranslations(TEXTS);
    const hasSkills = skills.length > 0;
    return (
        <Section title={t('skills.title')}>
            {!hasSkills && <p className={MUTED}>{t('skills.none')}</p>}
            {hasSkills && (
                <Rows>
                    {skills.map((skill, index) => (
                        <SkillRow key={`${index}-${skill.slug}`} skill={skill} />
                    ))}
                </Rows>
            )}
        </Section>
    );
}

function SkillRow({ skill }: { skill: AgentPromptSkill }) {
    const t = useTranslations(TEXTS);
    const status = t(SKILL_STATUS_KEY[skill.status]);
    const size = t('size', { count: skill.tokens });
    if (skill.status === 'included') {
        return <Row label={skill.slug} value={`${status} · ${size}`} />;
    }
    return <Row label={skill.slug} value={size} note={status} />;
}

function ToolsSection({ tools }: { tools: string[] }) {
    const t = useTranslations(TEXTS);
    const hasTools = tools.length > 0;
    return (
        <Section title={t('tools.title', { count: tools.length })}>
            {!hasTools && <p className={MUTED}>{t('tools.none')}</p>}
            {hasTools && (
                <ul className="flex flex-wrap gap-1.5">
                    {tools.map((tool) => (
                        <li
                            key={tool}
                            className="max-w-full break-all rounded border border-border/60 px-1.5 py-0.5 font-mono text-[11px] text-text-secondary dark:border-border-dark/60 dark:text-text-secondary-dark"
                        >
                            {tool}
                        </li>
                    ))}
                </ul>
            )}
            <p className={MUTED}>{t('tools.later')}</p>
        </Section>
    );
}

function TextSection({ title, text }: { title: string; text: string }) {
    return (
        <Section title={title}>
            <pre
                dir="auto"
                className="whitespace-pre-wrap break-words rounded-lg border border-border bg-surface-secondary/50 p-3 font-mono text-xs text-text dark:border-border-dark dark:bg-white/5 dark:text-text-dark"
            >
                {text}
            </pre>
        </Section>
    );
}

/** Two digits that say something, however small the amount: a real cost never reads as 0. */
function formatCost(usd: number, locale: string): string {
    return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: 'USD',
        minimumSignificantDigits: 1,
        maximumSignificantDigits: 2,
    }).format(usd);
}
