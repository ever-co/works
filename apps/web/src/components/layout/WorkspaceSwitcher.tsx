'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Building2, Check, ChevronsUpDown, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { directionOfText } from '@/lib/utils/bidi';
import { cn } from '@/lib/utils/cn';
import {
    DropdownMenu,
    DropdownMenuTrigger,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import { useOrganizations } from '@/lib/hooks/use-organizations';
import { useActiveScope } from '@/lib/hooks/use-active-scope';
import { CreateOrganizationModal } from '../organizations/CreateOrganizationModal';
import type { WorkConfig } from '@/lib/api';
import type { OrganizationResponse } from '@ever-works/contracts/api';
import {
    navigateToWorkspaceDashboard,
    persistWorkspaceSelection,
    readWorkspaceSelection,
} from '@/lib/workspace-navigation';
import type { WorkspaceScope } from '@/lib/workspace-scope';

interface WorkspaceSwitcherProps {
    /**
     * Site config. Kept for callers: the trigger no longer draws the favicon or
     * the wordmark — the Ever mark beside it is the sidebar's one logo (A2).
     */
    config?: WorkConfig | null;
    /** Kept for callers; the wordmark it styled is gone (see `config`). */
    logoClassName?: string;
    /**
     * Collapsed sidebar variant — renders only the icon trigger (no
     * label, no chevron). The popover behaviour is identical.
     */
    isCollapsed?: boolean;
    /**
     * The signed-in person's name: the label of their personal workspace (the
     * bare Tenant), which the spec shows by name, not as "Personal".
     */
    personalLabel?: string | null;
}

function pickLabel(org: OrganizationResponse): string {
    return org.displayName ?? org.slug;
}

/**
 * The plate colour for a hue. 35 % lightness keeps the white initial at 4.5:1
 * or more against every hue (WCAG AA for small text); 42 % fell below it for
 * the yellows and greens.
 */
export function plateColor(hue: number): string {
    return `hsl(${hue} 32% 35%)`;
}

/**
 * The hue of an Organization's plate (shared Ever shell, A2: "initials on a
 * colour plate derived from the name"): stable for a name, so the same
 * Organization always gets the same colour, in every Ever app that uses this rule.
 */
export function plateHue(name: string): number {
    let hash = 0;
    for (const char of name) {
        hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 360;
    }
    return hash;
}

/**
 * A workspace's tile: its initial on a muted plate whose colour comes from its
 * name. `Building2` is used as a fallback when the initial would be empty.
 */
function WorkspaceTile({ label, size = 'sm' }: { label: string; size?: 'sm' | 'xs' | 'md' }) {
    const initial = label.charAt(0).toUpperCase();
    const hue = plateHue(label);
    const sizeClass =
        size === 'md'
            ? 'w-6 h-6 text-[11px]'
            : size === 'sm'
              ? 'w-7 h-7 text-xs'
              : 'w-5 h-5 text-[10px]';
    return (
        <div
            className={cn(
                'shrink-0 inline-flex items-center justify-center rounded-md',
                'text-white font-semibold',
                sizeClass,
            )}
            style={{ backgroundColor: plateColor(hue) }}
            data-testid="org-avatar"
            aria-hidden="true"
        >
            {initial || <Building2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
        </div>
    );
}

function sameWorkspace(left: WorkspaceScope, right: WorkspaceScope): boolean {
    return left.kind === 'personal'
        ? right.kind === 'personal'
        : right.kind === 'organization' && left.slug === right.slug;
}

const PERSONAL: WorkspaceScope = { kind: 'personal' };

const CHECK_ICON_CLASS = 'w-4 h-4 shrink-0 text-text-muted dark:text-text-muted-dark';
const ROW_LABEL_CLASS = 'flex-1 min-w-0 truncate text-text dark:text-text-dark';

type SwitcherTranslate = ReturnType<typeof useTranslations<'organizations.switcher'>>;

/**
 * The switch under way, if any. A switch saves the selection, then crosses
 * into it with a fresh document; the target stays "pending" until that
 * document replaces this one, so a second pick cannot race the first.
 */
function useWorkspaceSwitch(current: WorkspaceScope, t: SwitcherTranslate) {
    const [pending, setPending] = useState<WorkspaceScope | null>(null);

    // A page restored from the back/forward cache comes back mid-switch; it is
    // not switching any more.
    useEffect(() => {
        const onPageShow = (event: PageTransitionEvent) => {
            if (event.persisted) setPending(null);
        };
        window.addEventListener('pageshow', onPageShow);
        return () => window.removeEventListener('pageshow', onPageShow);
    }, []);

    const select = async (target: WorkspaceScope) => {
        // One switch at a time, and none to where the tab already is.
        if (pending !== null || sameWorkspace(target, current)) return;

        setPending(target);
        try {
            await persistWorkspaceSelection(target);
            navigateToWorkspaceDashboard(target);
            // Stay pending: the new document replaces this one.
        } catch {
            toast.error(t('switchFailed'));
            setPending(null);
        }
    };

    return { pending, setPending, select };
}

/**
 * The tab stands in an Organization the person's list does not have. Read the
 * list again first (one joined a moment ago is not in an older copy), and only
 * when a fresh, successful read still lacks it treat it as inaccessible: the
 * one change besides an explicit switch that moves the person. They go to the
 * account's selection, which the API reads as their own workspace when the
 * selected Organization is the one they lost (and the read rewrites this
 * browser's copy, so the home address no longer leads back into it).
 */
function useLostAccessRecovery(
    missingSlug: string | null,
    mutate: () => Promise<unknown>,
    onRecover: (destination: WorkspaceScope) => void,
    t: SwitcherTranslate,
) {
    const [recheckedSlug, setRecheckedSlug] = useState<string | null>(null);
    const recheckStarted = useRef<string | null>(null);
    const recovering = useRef(false);

    useEffect(() => {
        if (missingSlug === null || recheckStarted.current === missingSlug) return;
        recheckStarted.current = missingSlug;
        void mutate().then(() => setRecheckedSlug(missingSlug));
    }, [missingSlug, mutate]);

    useEffect(() => {
        if (recheckedSlug === null || missingSlug !== recheckedSlug || recovering.current) return;
        recovering.current = true;
        toast.error(t('lostAccess'));
        const lost = recheckedSlug;
        readWorkspaceSelection()
            .then((selection) =>
                selection.kind === 'organization' && selection.slug === lost ? PERSONAL : selection,
            )
            .catch(() => PERSONAL)
            .then((destination) => {
                onRecover(destination);
                navigateToWorkspaceDashboard(destination);
            });
    }, [missingSlug, recheckedSlug, onRecover, t]);
}

/**
 * Shared Ever shell, A2: with no Organization yet the trigger IS the way to
 * make one — it reads "Create organization" and opens the create dialog
 * directly, instead of a menu holding a single entry.
 */
function CreateOrganizationTrigger({
    isCollapsed,
    label,
    onCreate,
}: {
    isCollapsed: boolean;
    label: string;
    onCreate: () => void;
}) {
    return (
        <button
            type="button"
            onClick={onCreate}
            aria-label={isCollapsed ? label : undefined}
            data-testid="workspace-switcher-create"
            className={cn(
                'flex items-center gap-1.5 rounded-md transition-colors cursor-pointer',
                'text-sm font-medium text-text dark:text-text-dark',
                'hover:bg-surface-tertiary/50 dark:hover:bg-card-primary-dark',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                isCollapsed ? 'justify-center p-1' : 'w-full px-1.5 py-1',
            )}
        >
            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md border border-dashed border-border-secondary dark:border-border-secondary-dark">
                <Plus
                    className="size-4 text-text-muted dark:text-text-muted-dark"
                    strokeWidth={1.5}
                    aria-hidden="true"
                />
            </span>
            {!isCollapsed && <span className="min-w-0 flex-1 truncate text-start">{label}</span>}
        </button>
    );
}

/**
 * The trigger's leading icon: a spinner while a switch is under way, else the
 * workspace's tile — or, for an Organization page whose list has not arrived
 * (or failed), a quiet placeholder.
 */
function LeadingIcon({
    isPending,
    isKnown,
    label,
}: {
    isPending: boolean;
    isKnown: boolean;
    label: string;
}) {
    if (isPending) {
        return (
            <span
                aria-hidden="true"
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-surface-tertiary dark:bg-surface-tertiary-dark"
                data-testid="workspace-switcher-pending"
            >
                <Loader2
                    className="size-4 animate-spin text-text-muted dark:text-text-muted-dark"
                    strokeWidth={1.5}
                />
            </span>
        );
    }
    if (isKnown) return <WorkspaceTile label={label} size="md" />;
    return (
        <span
            aria-hidden="true"
            className="size-6 shrink-0 rounded-md bg-surface-tertiary dark:bg-surface-tertiary-dark"
        />
    );
}

/**
 * The expanded trigger's text: the workspace's name, then (A2) one muted line
 * with an Organization's address, then the button's purpose for screen readers.
 */
function TriggerText({
    label,
    address,
    heading,
}: {
    label: string;
    address: string | null;
    heading: string;
}) {
    return (
        <span className="flex flex-1 min-w-0 flex-col text-start">
            <span
                dir={directionOfText(label)}
                className="truncate text-sm font-semibold text-text dark:text-text-dark"
                data-testid="workspace-switcher-label"
            >
                {label}
            </span>
            {/* The spaces keep the parts apart in the button's name; a
                flex column does not render them. */}{' '}
            {address !== null && (
                <span
                    dir="auto"
                    className="truncate text-xs text-text-muted dark:text-text-muted-dark"
                    data-testid="workspace-switcher-address"
                >
                    {address}
                </span>
            )}{' '}
            <span className="sr-only">{heading}</span>
        </span>
    );
}

/** One workspace in the menu, with a check mark (and `aria-current`) on the tab's own. */
function WorkspaceRow({
    label,
    isCurrent,
    disabled,
    onSelect,
    testId,
}: {
    label: string;
    isCurrent: boolean;
    disabled: boolean;
    onSelect: () => void;
    testId?: string;
}) {
    return (
        <DropdownMenuItem
            onClick={onSelect}
            className="cursor-pointer"
            disabled={disabled}
            // The current row says so to assistive technology too, not only
            // with the check mark.
            aria-current={isCurrent ? 'true' : undefined}
        >
            <div className="flex items-center gap-2 w-full text-start" data-testid={testId}>
                <WorkspaceTile label={label} size="xs" />
                <span dir={directionOfText(label)} className={ROW_LABEL_CLASS}>
                    {label}
                </span>
                {isCurrent && (
                    <Check className={CHECK_ICON_CLASS} strokeWidth={1.5} aria-hidden="true" />
                )}
            </div>
        </DropdownMenuItem>
    );
}

/** The Organization the tab stands in when a settled, successful list read lacks it. */
function missingOrganizationSlug(
    slug: string | null,
    listSettled: boolean,
    activeOrganization: OrganizationResponse | null,
): string | null {
    if (!listSettled || activeOrganization !== null) return null;
    return slug;
}

/** The personal workspace is shown by the person's name (spec §5.5 (b)), "Personal" without one. */
function personalWorkspaceName(
    personalLabel: string | null | undefined,
    t: SwitcherTranslate,
): string {
    return personalLabel?.trim() || t('personal');
}

/** Announced once, when a switch starts. */
function SwitchStatus({ isPending, label }: { isPending: boolean; label: string }) {
    const t = useTranslations('organizations.switcher');
    return (
        <span role="status" className="sr-only">
            {isPending ? t('switching', { name: label }) : ''}
        </span>
    );
}

interface ShownWorkspace {
    readonly label: string;
    /** False for an Organization page whose list has not arrived (or failed): its slug stands in. */
    readonly isKnown: boolean;
    /** A2: the address line, for a known Organization when no switch is under way. */
    readonly address: string | null;
}

function describeShown(
    shown: WorkspaceScope,
    organizations: readonly OrganizationResponse[],
    personalName: string,
    isPending: boolean,
): ShownWorkspace {
    if (shown.kind === 'personal') return { label: personalName, isKnown: true, address: null };
    const org = organizations.find((candidate) => candidate.slug === shown.slug);
    if (org === undefined) return { label: shown.slug, isKnown: false, address: null };
    return { label: pickLabel(org), isKnown: true, address: isPending ? null : org.slug };
}

function SwitcherTrigger({
    isCollapsed,
    isPending,
    shown,
    heading,
}: {
    isCollapsed: boolean;
    isPending: boolean;
    shown: ShownWorkspace;
    heading: string;
}) {
    return (
        <DropdownMenuTrigger
            className={cn(
                'rounded-md transition-colors cursor-pointer',
                'focus:outline-none focus-visible:outline-none',
                'hover:bg-surface-tertiary/50 dark:hover:bg-card-primary-dark',
                'disabled:cursor-progress',
                // Collapsed: fill the column and center the icon so it
                // sits in the same x position as the "+ New" button
                // beneath it. Expanded keeps the chip layout.
                isCollapsed ? 'flex justify-center p-1' : 'w-full px-1.5 py-1',
            )}
            // WCAG 2.5.3 (label in name): where the name shows, the button's
            // name starts with it (the visible text, then "Switch organization",
            // screen-reader only). An `aria-label` would replace the visible text.
            // The collapsed trigger shows no text, so it is named outright.
            aria-label={isCollapsed ? heading : undefined}
            aria-busy={isPending || undefined}
            disabled={isPending}
        >
            <div
                className={cn(
                    'flex items-center min-w-0',
                    isCollapsed ? 'justify-center' : 'gap-1.5 w-full',
                )}
            >
                <LeadingIcon isPending={isPending} isKnown={shown.isKnown} label={shown.label} />
                {!isCollapsed && (
                    <>
                        <TriggerText
                            label={shown.label}
                            address={shown.address}
                            heading={heading}
                        />
                        <ChevronsUpDown
                            className={CHECK_ICON_CLASS}
                            strokeWidth={1.5}
                            aria-hidden="true"
                        />
                    </>
                )}
            </div>
        </DropdownMenuTrigger>
    );
}

function SwitcherMenu({
    organizations,
    personalName,
    current,
    activeOrganization,
    isPending,
    isLoading,
    onSelect,
    onCreate,
}: {
    organizations: readonly OrganizationResponse[];
    personalName: string;
    current: WorkspaceScope;
    activeOrganization: OrganizationResponse | null;
    isPending: boolean;
    isLoading: boolean;
    onSelect: (target: WorkspaceScope) => void;
    onCreate: () => void;
}) {
    const t = useTranslations('organizations.switcher');
    const activeOrganizationId = activeOrganization?.id ?? null;
    const hasOrgs = organizations.length > 0;
    // A2: say so when there is nowhere else to switch to.
    const nowhereElse =
        activeOrganizationId !== null &&
        organizations.every((org) => org.id === activeOrganizationId);

    return (
        <DropdownMenuContent side="bottom" align="start" className="w-60">
            <DropdownMenuLabel>{t('label')}</DropdownMenuLabel>
            {/* Spec §5.5 (b): the person's own workspace is the first row,
                named after them, so leaving an Organization is a choice
                in the same list rather than an accident of a link. */}
            {hasOrgs && (
                <WorkspaceRow
                    label={personalName}
                    isCurrent={current.kind === 'personal'}
                    disabled={isPending}
                    onSelect={() => onSelect(PERSONAL)}
                    testId="workspace-switcher-personal"
                />
            )}
            {organizations.map((org) => (
                <WorkspaceRow
                    key={org.id}
                    label={pickLabel(org)}
                    isCurrent={org.id === activeOrganizationId}
                    disabled={isPending}
                    onSelect={() => onSelect({ kind: 'organization', slug: org.slug })}
                />
            ))}
            {nowhereElse && (
                <DropdownMenuItem disabled className="text-text-muted dark:text-text-muted-dark">
                    {t('noOther')}
                </DropdownMenuItem>
            )}
            {hasOrgs && <DropdownMenuSeparator />}
            {isLoading && !hasOrgs && (
                <DropdownMenuItem disabled className="text-text-muted">
                    {t('loading')}
                </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={onCreate} className="cursor-pointer">
                <div className="flex items-center gap-2 w-full text-start">
                    <span className="w-5 h-5 inline-flex items-center justify-center shrink-0">
                        <Plus
                            className="w-4 h-4 text-text-muted dark:text-text-muted-dark"
                            strokeWidth={1.5}
                        />
                    </span>
                    <span className={ROW_LABEL_CLASS}>{t('addNew')}</span>
                </div>
            </DropdownMenuItem>
        </DropdownMenuContent>
    );
}

/**
 * EW-660 (Tenants & Organizations Phase 8) — top-of-sidebar component
 * showing the workspace the tab is in, with a popover to switch between the
 * person's own workspace (the bare Tenant, named after them — spec §5.5 (b))
 * and their Organizations, or to create one.
 *
 * The whole row is a single dropdown trigger:
 *
 *   [workspace tile] [label] [chevron]
 *
 * What it shows is always the tab's workspace (from the URL): an Organization
 * page shows that Organization — its slug while the list loads — and a
 * personal page shows the person's name. It never stands in "the first
 * Organization" for a page that is not in it: that made a tab look as if it had
 * switched Organization on its own.
 *
 * A switch is the only way to change workspace. It saves the selection (the
 * account's, copied into this browser for the proxy), then crosses into it with
 * a fresh document. From the click until the new page replaces this one the
 * trigger shows the target with a spinner and cannot be reopened, so a slow
 * load reads as "switching", not as "nothing happened", and a second click
 * cannot start a competing switch.
 *
 * The trigger renders in every state (including zero-org), so the user
 * can always reach "+ Create Organization".
 *
 * When `isCollapsed`, the trigger renders just the leading icon — the
 * label + chevron are hidden and the dropdown still opens on click.
 */
export function WorkspaceSwitcher({ isCollapsed = false, personalLabel }: WorkspaceSwitcherProps) {
    const t = useTranslations('organizations.switcher');
    const { organizations, isLoading, error, mutate } = useOrganizations();
    const { slug, activeOrganization, scope: current } = useActiveScope();
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const { pending, setPending, select } = useWorkspaceSwitch(current, t);

    const listSettled = !isLoading && error === null;
    useLostAccessRecovery(
        missingOrganizationSlug(slug, listSettled, activeOrganization),
        mutate,
        setPending,
        t,
    );

    const personalName = personalWorkspaceName(personalLabel, t);
    const openCreate = () => setIsCreateOpen(true);
    const createModal = (
        <CreateOrganizationModal open={isCreateOpen} onOpenChange={setIsCreateOpen} />
    );

    // With no Organization yet the trigger opens the create dialog. Only a read
    // that SUCCEEDED and found none: a failed read keeps the menu, or a person
    // with Organizations would be shown only "Create organization". A tab
    // inside an Organization keeps the menu too, whatever the list says.
    if (organizations.length === 0 && listSettled && slug === null) {
        return (
            <>
                <CreateOrganizationTrigger
                    isCollapsed={isCollapsed}
                    label={t('createNew')}
                    onCreate={openCreate}
                />
                {createModal}
            </>
        );
    }

    // What the trigger shows: the switch under way, else the tab's workspace.
    const isPending = pending !== null;
    const shown = describeShown(pending ?? current, organizations, personalName, isPending);

    return (
        <>
            <DropdownMenu>
                <SwitcherTrigger
                    isCollapsed={isCollapsed}
                    isPending={isPending}
                    shown={shown}
                    heading={t('heading')}
                />
                <SwitchStatus isPending={isPending} label={shown.label} />
                <SwitcherMenu
                    organizations={organizations}
                    personalName={personalName}
                    current={current}
                    activeOrganization={activeOrganization}
                    isPending={isPending}
                    isLoading={isLoading}
                    onSelect={select}
                    onCreate={openCreate}
                />
            </DropdownMenu>
            {createModal}
        </>
    );
}
