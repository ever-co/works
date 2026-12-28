'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Inbox } from 'lucide-react';
import { Select } from '@/components/ui/select';
import {
    ServerSearchSelect,
    type ServerSearchOption,
    type ServerSearchPage,
} from '@/components/ui/server-search-select';
import { getWorkForStatusRefresh } from '@/app/actions/dashboard/works';
import { cn } from '@/lib/utils/cn';
import { normalizeWorkKind, WORK_KINDS, WORK_KIND_PRESENTATION } from '@/lib/work-kinds/catalog';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { readWorkOptions, WORK_PICKER_LIMIT, type WorkOption } from './work-options';

const NO_WORK_ICON = 'none';

const WORK_KIND_ICONS: Record<string, React.ReactNode> = {
    [NO_WORK_ICON]: <Inbox className="size-3.5 text-text-muted dark:text-text-muted-dark" />,
    ...Object.fromEntries(
        WORK_KINDS.map((kind) => {
            const { icon: Icon, tone } = WORK_KIND_PRESENTATION[kind];
            return [
                kind,
                <span
                    key={kind}
                    className={cn('grid size-4 shrink-0 place-items-center rounded-[3px]', tone)}
                >
                    <Icon className="size-2.5" />
                </span>,
            ];
        }),
    ),
};

export interface WorkSelectProps {
    readonly value: string;
    readonly onValueChange: (value: string) => void;
    readonly disabled?: boolean;
    readonly size?: 'xs' | 'sm' | 'default';
    readonly noneLabel: string;
    readonly placeholder?: string;
    readonly testId?: string;
    /** Lands on the trigger button so a `<label htmlFor>` can address it. */
    readonly id?: string;
    /** APW-08 T40 — only Works of these kinds are offered (e.g. `['app']`). Omitted = every kind. */
    readonly kinds?: readonly string[];
    /** APW-08 T40 — told how many Works the picker offers once they are loaded. */
    readonly onLoaded?: (count: number) => void;
    /** APW-08 T40 — only Works the caller owns (`userRole: owner`), not ones shared with them. */
    readonly ownedOnly?: boolean;
}

function isOffered(work: WorkOption, ownedOnly: boolean): boolean {
    return !ownedOnly || work.userRole === 'owner';
}

function countOffered(works: readonly WorkOption[], ownedOnly: boolean): number {
    return works.filter((w) => isOffered(w, ownedOnly)).length;
}

function toOption(work: Pick<WorkOption, 'id' | 'name' | 'kind'>): ServerSearchOption {
    return { value: work.id, label: work.name, iconKey: normalizeWorkKind(work.kind) };
}

async function findWork(id: string): Promise<ServerSearchOption | null> {
    const work = await getWorkForStatusRefresh(id);
    return work && toOption({ id: work.id, name: work.name, kind: work.kind ?? null });
}

/** With more Works than one page holds, a search field asks the server. */
export function WorkSelect({
    value,
    onValueChange,
    disabled = false,
    size = 'default',
    noneLabel,
    placeholder,
    testId,
    id,
    kinds,
    onLoaded,
    ownedOnly = false,
}: WorkSelectProps) {
    const [works, setWorks] = useState<WorkOption[]>([]);
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(true);
    const tUi = useTranslations('common.ui');
    /** Empty when the failure came without a text of its own. */
    const [loadError, setLoadError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const read = await readWorkOptions({
                    kinds,
                    ownedOnly,
                    isCancelled: () => cancelled,
                });
                if (cancelled) return;
                setLoadError(read.error);
                if (read.isRead) {
                    setWorks(read.works);
                    setHasMore(read.hasMore);
                    onLoaded?.(countOffered(read.works, ownedOnly));
                }
            } catch (err) {
                if (!cancelled) {
                    setLoadError(readableErrorMessage(err, ''));
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
        // Loaded once per mount: `kinds` is fixed for a picker and `onLoaded` is a notification.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const offered = useMemo(() => {
        // `ownedOnly`: offer only the caller's own Works (the Task / Goal APIs
        // accept no other), but keep the CURRENT selection with its name even
        // when it is a shared Work, so an existing value still reads right.
        if (!ownedOnly) return works;
        return works.filter((w) => w.userRole === 'owner' || w.id === value);
    }, [works, value, ownedOnly]);
    const firstPage = useMemo(
        () => ({ options: offered.map(toOption), hasMore }),
        [offered, hasMore],
    );
    const isLong = hasMore || offered.length > WORK_PICKER_LIMIT;

    const options = useMemo(() => {
        if (!value || offered.some((w) => w.id === value)) return offered;
        return [{ id: value, name: `${value.slice(0, 8)}…`, kind: null }, ...offered];
    }, [offered, value]);

    const search = async (text: string): Promise<ServerSearchPage> => {
        const read = await readWorkOptions({ kinds, ownedOnly, search: text });
        if (!read.isRead) throw new Error(read.error);
        const found = read.works.filter((w) => isOffered(w, ownedOnly));
        return { options: found.map(toOption), hasMore: read.hasMore };
    };

    return (
        <div className="space-y-1">
            {isLong ? (
                <ServerSearchSelect
                    id={id}
                    value={value}
                    onValueChange={onValueChange}
                    disabled={disabled}
                    size={size}
                    testId={testId}
                    iconMap={WORK_KIND_ICONS}
                    noneOption={{ value: '', label: noneLabel, iconKey: NO_WORK_ICON }}
                    unknownIconKey={normalizeWorkKind(null)}
                    firstPage={firstPage}
                    search={search}
                    findChosen={findWork}
                />
            ) : (
                <Select
                    id={id}
                    value={value}
                    onValueChange={onValueChange}
                    disabled={disabled || loading}
                    size={size}
                    placeholder={placeholder}
                    data-testid={testId}
                    iconMap={WORK_KIND_ICONS}
                >
                    <option value="" data-icon={NO_WORK_ICON}>
                        {noneLabel}
                    </option>
                    {options.map((w) => (
                        <option key={w.id} value={w.id} data-icon={normalizeWorkKind(w.kind)}>
                            {w.name}
                        </option>
                    ))}
                </Select>
            )}
            {loadError !== null && (
                <p className="text-[11px] text-danger" role="alert">
                    {loadError || tUi('listLoadFailed')}
                </p>
            )}
        </div>
    );
}
