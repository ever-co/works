'use client';

import { useId, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown } from 'lucide-react';
import type { AgentToolSource, ScopeToolAccessPayload } from '@ever-works/contracts';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { toolAccessState, type ToolAccessChange, type ToolAccessState } from '@/lib/tool-access';

interface Props {
    access: ScopeToolAccessPayload;
    isBusy: boolean;
    onChange: (change: ToolAccessChange) => Promise<boolean>;
    testIdPrefix: string;
}

interface ToolRow {
    name: string;
    description: string;
    source: AgentToolSource;
    state: ToolAccessState;
}

const GROUPS = [
    { source: 'builtin', labelKey: 'groupBuiltin' },
    { source: 'facade', labelKey: 'groupFacade' },
    { source: 'domain', labelKey: 'groupDomain' },
] as const;

const isBlocked = (row: ToolRow): boolean => row.state.kind !== 'allowed';

function matches(row: ToolRow, search: string): boolean {
    const wanted = search.trim().toLowerCase();
    const text = `${row.name} ${row.description}`.toLowerCase();
    return text.includes(wanted);
}

/** Closed groups with a search, because an Agent has far more tools than fit a settings page. */
export function ToolAccessList({ access, isBusy, onChange, testIdPrefix }: Props) {
    const t = useTranslations('dashboard.toolAccessCard');
    const tGroups = useTranslations('dashboard.agentsPage.capabilities.tools');
    const [search, setSearch] = useState('');
    const [isBlockedOnly, setIsBlockedOnly] = useState(false);
    const [openGroups, setOpenGroups] = useState<readonly AgentToolSource[]>([]);

    const rows = useMemo<ToolRow[]>(
        () =>
            access.tools.map((tool) => ({
                name: tool.name,
                description: tool.description,
                source: tool.source,
                state: toolAccessState(tool, access),
            })),
        [access],
    );

    const isFiltered = isBlockedOnly || search.trim() !== '';
    const shown = rows.filter((row) => {
        const isWanted = !isBlockedOnly || isBlocked(row);
        return isWanted && matches(row, search);
    });

    const toggleGroup = (source: AgentToolSource) => {
        setOpenGroups((current) => {
            if (current.includes(source)) return current.filter((open) => open !== source);
            return [...current, source];
        });
    };

    return (
        <div className="space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                    <Input
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder={t('search')}
                        aria-label={t('search')}
                        data-testid={`${testIdPrefix}-search`}
                    />
                </div>
                <Checkbox
                    checked={isBlockedOnly}
                    onChange={(event) => setIsBlockedOnly(event.target.checked)}
                    label={t('blockedOnly')}
                    data-testid={`${testIdPrefix}-blocked-only`}
                />
            </div>

            {shown.length === 0 && (
                <p className="text-xs text-text-muted dark:text-text-muted-dark">{t('noMatch')}</p>
            )}

            <div className="space-y-2">
                {GROUPS.map((group) => {
                    const groupRows = shown.filter((row) => row.source === group.source);
                    if (groupRows.length === 0) return null;
                    const allRows = rows.filter((row) => row.source === group.source);
                    return (
                        <ToolGroup
                            key={group.source}
                            label={tGroups(group.labelKey)}
                            rows={groupRows}
                            blocked={allRows.filter(isBlocked).length}
                            total={allRows.length}
                            isOpen={isFiltered || openGroups.includes(group.source)}
                            isLocked={isFiltered}
                            onToggle={() => toggleGroup(group.source)}
                            isBusy={isBusy}
                            onChange={onChange}
                            testIdPrefix={testIdPrefix}
                            testId={`${testIdPrefix}-group-${group.source}`}
                        />
                    );
                })}
            </div>
        </div>
    );
}

interface ToolGroupProps {
    label: string;
    /** The tools of the group that match the search. */
    rows: ToolRow[];
    /** How many tools of the whole group are blocked, whatever the search shows. */
    blocked: number;
    total: number;
    isOpen: boolean;
    /** A search shows every match, so its groups cannot be closed. */
    isLocked: boolean;
    onToggle: () => void;
    isBusy: boolean;
    onChange: Props['onChange'];
    testIdPrefix: string;
    testId: string;
}

function ToolGroup({
    label,
    rows,
    blocked,
    total,
    isOpen,
    isLocked,
    onToggle,
    isBusy,
    onChange,
    testIdPrefix,
    testId,
}: ToolGroupProps) {
    const t = useTranslations('dashboard.toolAccessCard');
    const listId = useId();

    return (
        <div className="rounded-md border border-card-border dark:border-border-secondary-dark">
            <button
                type="button"
                onClick={onToggle}
                disabled={isLocked}
                aria-expanded={isOpen}
                aria-controls={listId}
                className="flex w-full items-center gap-2 px-3 py-2.5 text-start"
                data-testid={testId}
            >
                <ChevronDown
                    className={cn(
                        'h-4 w-4 shrink-0 text-text-muted dark:text-text-muted-dark transition-transform',
                        !isOpen && '-rotate-90 rtl:rotate-90',
                    )}
                />
                <span className="min-w-0 flex-1 text-xs font-medium text-text dark:text-text-dark">
                    {label}
                </span>
                <span className="shrink-0 text-[11px] text-text-muted dark:text-text-muted-dark">
                    {t('groupBlocked', { blocked, total })}
                </span>
            </button>
            {isOpen && (
                <ul
                    id={listId}
                    className="divide-y divide-card-border dark:divide-border-secondary-dark border-t border-card-border dark:border-border-secondary-dark"
                >
                    {rows.map((row) => (
                        <ToolItem
                            key={row.name}
                            row={row}
                            isBusy={isBusy}
                            onChange={onChange}
                            testIdPrefix={testIdPrefix}
                        />
                    ))}
                </ul>
            )}
        </div>
    );
}

interface ToolItemProps {
    row: ToolRow;
    isBusy: boolean;
    onChange: Props['onChange'];
    testIdPrefix: string;
}

function ToolItem({ row, isBusy, onChange, testIdPrefix }: ToolItemProps) {
    const t = useTranslations('dashboard.toolAccessCard');
    const isDecidedHere = row.state.kind === 'allowed' || row.state.kind === 'blocked-here';

    return (
        <li className="flex items-center gap-4 px-3 py-2.5">
            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="break-all font-mono text-xs text-text dark:text-text-dark">
                        {row.name}
                    </span>
                    <BlockedBadge state={row.state} />
                </div>
                <p
                    dir="auto"
                    className="mt-0.5 line-clamp-2 text-xs text-text-muted dark:text-text-muted-dark"
                >
                    {row.description}
                </p>
            </div>
            <Switch
                className="mt-0 shrink-0"
                aria-label={t('allowTool', { tool: row.name })}
                checked={row.state.kind === 'allowed'}
                disabled={isBusy || !isDecidedHere}
                onChange={(allowed) => void onChange({ kind: 'tool', name: row.name, allowed })}
                data-testid={`${testIdPrefix}-tool-${row.name}`}
            />
        </li>
    );
}

function BlockedBadge({ state }: { state: ToolAccessState }) {
    const t = useTranslations('dashboard.toolAccessCard');
    if (state.kind === 'allowed') return null;

    const text = () => {
        if (state.kind === 'blocked-here') return t('blockedHere');
        if (state.kind === 'blocked-by-rule') return t('blockedByRule');
        return t(`blockedAbove.${state.level}`);
    };

    return (
        <span className="inline-flex items-center rounded-full bg-danger/10 px-2 py-0.5 text-[11px] text-danger">
            {text()}
        </span>
    );
}
