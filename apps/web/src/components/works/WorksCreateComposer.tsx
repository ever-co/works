'use client';

import { useMemo, useState, useTransition } from 'react';
import {
    AppWindow,
    BookOpen,
    Files,
    FolderInput,
    FolderOpen,
    GitBranch,
    Globe,
    Library,
    PenLine,
    ShoppingBag,
    Star,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { PromptComposer } from '@/components/common/PromptComposer';
import { PromptChipsRow, type PromptChip } from '@/components/common/PromptChipsRow';
import { usePromptExamples } from '@/components/common/composer/use-prompt-examples';
import { usePromptSeed } from '@/components/common/composer/use-prompt-seed';
import { Button } from '@/components/ui/button';
import { CreateProjectButton } from '@/components/works/CreateProjectButton';
import { useRouter } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { useStartFromPrompt } from '@/lib/hooks/use-start-from-prompt';
import { canonicalRepositoryUrl } from '@/lib/work-kinds/repository-url';
import {
    HIDDEN_WHEN_DISABLED_WORK_KINDS,
    isHiddenWhenDisabled,
} from '@/lib/work-kinds/flag-gated-kinds';

/**
 * Dashboard polish (2026-05-27) — Work-specific composer mounted at
 * the top of `/works`. Same shape as `MissionsList` (PromptComposer +
 * chips) and the entry view of `/works/new`, but routes the submit
 * into the existing `/works/new?mode=ai&kind=…` flow instead of
 * persisting inline.
 *
 * Mirrors `NewPageClient` / `NewWorkClient` deliberately:
 *   - The same Work kinds (no Mission/Idea — this is /works).
 *   - The same icons and placeholder examples per kind.
 *   - The same two affordances below the input: "Create Work
 *     Manually" → `/works/new?mode=manual`, "Import Existing Work"
 *     → `/works/new?mode=import`. We do NOT introduce a second
 *     creation surface — the canvas pages are the same.
 */
type InitialWorkKind =
    | 'website'
    | 'landing-page'
    | 'blog'
    | 'directory'
    | 'awesome-repo'
    | 'knowledge-base'
    | 'repo'
    | 'app'
    | 'store';

const WORK_KIND_ORDER: InitialWorkKind[] = [
    'website',
    'landing-page',
    'blog',
    'directory',
    'awesome-repo',
    // A generated help centre (how-to and reference articles in sections).
    'knowledge-base',
    // Self-build slice D (EW-766) — an existing code repository as a Work.
    'repo',
    // APW-01 T23 — the App Work. Fail-closed: absent unless the caller says
    // the kind is enabled (see `disabledKinds` below).
    'app',
    // A product catalog. Gated by `works-store`: "Soon" while that flag is off.
    'store',
];

const WORK_KIND_ICONS: Record<InitialWorkKind, LucideIcon> = {
    website: Globe,
    'landing-page': Files,
    blog: BookOpen,
    directory: FolderOpen,
    'awesome-repo': Star,
    // The Work-kind catalog's icons (`@/lib/work-kinds/catalog`).
    'knowledge-base': Library,
    repo: GitBranch,
    app: AppWindow,
    store: ShoppingBag,
};

const PROMPT_INPUT_ID = 'works-quick-add';

const KIND_INTENT_LABEL: Record<InitialWorkKind, string> = {
    website: 'website',
    'landing-page': 'landing page',
    blog: 'blog',
    directory: 'directory',
    'awesome-repo': 'awesome list repo',
    'knowledge-base': 'knowledge base',
    repo: 'code repository',
    app: 'app from a GitHub repository',
    store: 'store',
};

export interface WorksCreateComposerProps {
    /**
     * Work-kind chip values whose `works-<value>` flag resolved to disabled
     * server-side (`getDisabledWorkKinds`). A fail-closed kind in this list
     * (`app`, APW-01 T23 / FR-47) is left out of the row entirely.
     *
     * Defaults to the fail-closed list itself, so a caller that does not
     * evaluate flags can never surface the App chip by omission.
     */
    disabledKinds?: readonly string[];
    /** Whether this installation creates Projects; only then the button is there. */
    projectWorksEnabled?: boolean;
}

export function WorksCreateComposer({
    disabledKinds = HIDDEN_WHEN_DISABLED_WORK_KINDS,
    projectWorksEnabled = false,
}: WorksCreateComposerProps = {}) {
    const t = useTranslations('dashboard.workCreation');
    const router = useRouter();
    const [prompt, setPrompt] = useState('');
    const [selectedKind, setSelectedKind] = useState<InitialWorkKind>('website');
    const [submitting, startSubmit] = useTransition();
    const startFromPrompt = useStartFromPrompt();
    const seedPrompt = usePromptSeed({
        value: prompt,
        onChange: setPrompt,
        inputId: PROMPT_INPUT_ID,
    });

    const disabledSet = useMemo(() => new Set<string>(disabledKinds), [disabledKinds]);

    // Effective selection, derived during render the way `/works/new` does
    // it: a kind whose flag is off shows as an inert "Soon" chip, so it must
    // never be the active selection either (not even the `website` default).
    const effectiveKind: InitialWorkKind = disabledSet.has(selectedKind)
        ? (WORK_KIND_ORDER.find((k) => !disabledSet.has(k)) ?? 'website')
        : selectedKind;

    const { placeholderExamples, promptFor } = usePromptExamples(effectiveKind);

    const chips: ReadonlyArray<PromptChip<InitialWorkKind>> = useMemo(
        () =>
            WORK_KIND_ORDER.filter((k) => !(isHiddenWhenDisabled(k) && disabledSet.has(k))).map(
                (k) => ({
                    value: k,
                    label: t(`kinds.${k}`),
                    Icon: WORK_KIND_ICONS[k],
                    // The same "Soon" rule as `/works/new`: a kind whose
                    // `works-<value>` flag is off (today `store`) shows as an
                    // inert chip the row never emits.
                    comingSoon: disabledSet.has(k),
                }),
            ),
        [t, disabledSet],
    );

    const submit = () => {
        const description = prompt.trim();
        if (description.length < 10) {
            toast.error(t('promptHints.minLength'));
            return;
        }
        startSubmit(() => {
            // A Repository Work has nothing to generate — hand the text
            // (a repo URL, typically) to the Repository form, no chat turn.
            // An App Work (APW-01 T23) also starts from a repository URL on its
            // own form; same canonical-only rule.
            if (effectiveKind === 'repo' || effectiveKind === 'app') {
                // Only canonical coordinates may ride in the query string:
                // pasted remotes routinely carry a token in the user-info
                // section, and a query parameter reaches browser history,
                // the referrer of every later request and any proxy log.
                // Anything that does not reduce to owner/repo routes with
                // no seed at all, and the user types it into the form.
                const canonical = canonicalRepositoryUrl(description);
                const params = new URLSearchParams({
                    mode: 'manual',
                    kind: effectiveKind,
                    ...(canonical ? { prompt: canonical } : {}),
                });
                router.push(`${ROUTES.DASHBOARD_WORKS_NEW}?${params.toString()}`);
                return;
            }
            // Send the prompt into chat so the AI can iterate while the
            // user lands on the AI form. `/works/new?mode=ai&kind=…`
            // skips the entry view and renders the form directly.
            startFromPrompt(description, { intent: KIND_INTENT_LABEL[effectiveKind] });
            const params = new URLSearchParams({ mode: 'ai', kind: effectiveKind });
            router.push(`${ROUTES.DASHBOARD_WORKS_NEW}?${params.toString()}`);
        });
    };

    return (
        <div className="mb-8 space-y-3">
            <PromptComposer
                inputId={PROMPT_INPUT_ID}
                value={prompt}
                onChange={setPrompt}
                onSubmit={submit}
                submitting={submitting}
                placeholderExamples={placeholderExamples}
                rows={4}
                ariaLabel={t('promptLabel')}
                submitTitle={t('promptHints.submitTitle')}
                testId="works-quick-add"
                chipsBelow={
                    <div className="space-y-2">
                        <PromptChipsRow<InitialWorkKind>
                            chips={chips}
                            value={effectiveKind}
                            onChange={(v) => {
                                if (!v) return;
                                setSelectedKind(v);
                                // Picking a kind writes that kind's example
                                // into the input — the chip hands over a
                                // real prompt to edit, not just a hint.
                                seedPrompt(promptFor(v));
                            }}
                            ariaLabel={t('promptLabel')}
                            testIdPrefix="works-quick-add"
                        />
                        <p className="text-xs text-text-muted dark:text-text-muted-dark px-1">
                            {t(`kindDescriptions.${effectiveKind}`)}
                        </p>
                    </div>
                }
            />

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 dark:border-border-dark/60 bg-surface/60 dark:bg-surface-dark/60 px-4 py-3">
                <p className="text-sm text-text-secondary dark:text-text-secondary-dark">
                    {t('or')}
                </p>
                <div className="flex flex-wrap gap-2">
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="gap-1.5"
                        onClick={() => router.push(`${ROUTES.DASHBOARD_WORKS_NEW}?mode=manual`)}
                    >
                        <PenLine className="w-3.5 h-3.5" />
                        {t('buttons.manual')}
                    </Button>
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="gap-1.5"
                        onClick={() => router.push(`${ROUTES.DASHBOARD_WORKS_NEW}?mode=import`)}
                    >
                        <FolderInput className="w-3.5 h-3.5" />
                        {t('buttons.import')}
                    </Button>
                    {projectWorksEnabled && <CreateProjectButton />}
                </div>
            </div>
        </div>
    );
}
