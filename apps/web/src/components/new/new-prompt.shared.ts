import {
    AppWindow,
    BookOpen,
    Bot,
    Building2,
    Files,
    FolderOpen,
    GitBranch,
    Globe,
    Library,
    Lightbulb,
    ListChecks,
    ShoppingBag,
    Star,
    Target,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ROUTES } from '@/lib/constants';

/**
 * The "start something" catalog, shared by every surface that offers the prompt
 * + kind chips: `/new` (the dedicated page) and the Dashboard composer.
 *
 * Extracted from `NewPageClient` so the two surfaces cannot drift — a chip that
 * exists on one and not the other, or a placeholder or route that disagrees,
 * would be a bug in the product's most-used entry point. The only per-surface
 * differences are `rows` and whether the chip description line is rendered;
 * both live at the call site.
 */

/**
 * The chip CATALOG itself lives one level up, in `@/lib/work-kinds/chip-values`
 * — a module with no `'use client'` directive — and is re-exported here.
 *
 * It is not declared in this file, and that is load-bearing in two directions:
 *
 *  - the two server components `app/[locale]/(dashboard)/new/page.tsx` and
 *    `…/works/new/page.tsx` import the arrays directly and hand them to
 *    `getDisabledWorkKinds`, whose first act is `values.filter(…)`. A server
 *    component that imports a plain value from a CLIENT module receives a client
 *    reference rather than the array, which threw
 *    `TypeError: a.filter is not a function` during the server render and 500'd
 *    both pages. `chip-values.ts` exists to be the one module both sides may read;
 *  - `lib/work-kinds/chip-values.unit.spec.ts` asserts **identity**, not equality
 *    (`expect(VIA_NEW_INDEX).toBe(ALL_NEW_CHIP_VALUES)`), and asserts that the
 *    array is declared exactly once in the tree. A second literal here would pass
 *    an equality check and then drift silently, which is the failure that spec was
 *    written to catch.
 *
 * Everything BELOW this re-export — icons, placeholders, descriptions, routes —
 * is genuinely per-surface presentation and stays here, shared by `/new` and the
 * Dashboard composer.
 */
export { CHIP_ORDER, ALL_NEW_CHIP_VALUES, type ChipType } from '@/lib/work-kinds/chip-values';
import type { ChipType } from '@/lib/work-kinds/chip-values';

export const CHIP_ICONS: Record<ChipType, LucideIcon> = {
    mission: Target,
    idea: Lightbulb,
    agent: Bot,
    task: ListChecks,
    website: Globe,
    'landing-page': Files,
    blog: BookOpen,
    // Distinct icon from `landing-page` — Greptile P2: shared `Files`
    // makes the two chips visually indistinguishable in the chip row.
    directory: FolderOpen,
    'awesome-repo': Star,
    // The same icon the Work-kind catalog (`@/lib/work-kinds/catalog`) uses.
    'knowledge-base': Library,
    repo: GitBranch,
    // APW-01 T23 — the same icon the Work-kind catalog uses for `app`.
    app: AppWindow,
    // EW-662 Phase 10 — same `Building2` icon the WorkspaceSwitcher
    // empty state uses for consistency.
    company: Building2,
    // The same icon the Work-kind catalog uses for `store`, so a Store Work's
    // chip and its kind badge match.
    store: ShoppingBag,
};

/** The intent prefix handed to the chat AI for each chip. */
export const CHIP_INTENT_LABEL: Record<ChipType, string> = {
    mission: 'Mission',
    idea: 'Idea',
    agent: 'Agent',
    task: 'Task',
    website: 'website',
    'landing-page': 'landing page',
    blog: 'blog',
    directory: 'directory',
    'awesome-repo': 'awesome list repo',
    'knowledge-base': 'knowledge base',
    repo: 'code repository',
    app: 'app from a GitHub repository',
    company: 'Company',
    store: 'store',
};

/** Chips whose submit lands on a dedicated canvas (no prompt prefill). */
export const CHIP_TO_CANVAS_ROUTE: Partial<Record<ChipType, string>> = {
    agent: ROUTES.DASHBOARD_AGENT_NEW,
    task: ROUTES.DASHBOARD_TASK_NEW,
    website: ROUTES.DASHBOARD_WORKS_NEW,
    'landing-page': ROUTES.DASHBOARD_WORKS_NEW,
    blog: ROUTES.DASHBOARD_WORKS_NEW,
    directory: ROUTES.DASHBOARD_WORKS_NEW,
    'awesome-repo': ROUTES.DASHBOARD_WORKS_NEW,
    'knowledge-base': ROUTES.DASHBOARD_WORKS_NEW,
    repo: ROUTES.DASHBOARD_WORKS_NEW,
    app: ROUTES.DASHBOARD_WORKS_NEW,
    store: ROUTES.DASHBOARD_WORKS_NEW,
};

/** Chips that create a Work of a named kind. */
export const CHIP_TO_WORK_KIND: Partial<Record<ChipType, string>> = {
    website: 'website',
    'landing-page': 'landing-page',
    blog: 'blog',
    directory: 'directory',
    'awesome-repo': 'awesome-repo',
    'knowledge-base': 'knowledge-base',
    repo: 'repo',
    app: 'app',
    store: 'store',
};

/** Minimum trimmed prompt length the shared composer submits. */
export const NEW_PROMPT_MIN_LENGTH = 10;
