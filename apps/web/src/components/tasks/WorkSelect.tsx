'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Inbox } from 'lucide-react';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils/cn';
import { normalizeWorkKind, WORK_KINDS, WORK_KIND_PRESENTATION } from '@/lib/work-kinds/catalog';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { readWorkOptions, type WorkOption } from './work-options';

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

function countOffered(works: readonly WorkOption[], ownedOnly: boolean): number {
    if (!ownedOnly) return works.length;
    return works.filter((w) => w.userRole === 'owner').length;
}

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

    const options = useMemo(() => {
        // `ownedOnly`: offer only the caller's own Works (the Task / Goal APIs
        // accept no other), but keep the CURRENT selection with its name even
        // when it is a shared Work, so an existing value still reads right.
        const offered = ownedOnly
            ? works.filter((w) => w.userRole === 'owner' || w.id === value)
            : works;
        if (!value || offered.some((w) => w.id === value)) return offered;
        return [{ id: value, name: `${value.slice(0, 8)}…`, kind: null }, ...offered];
    }, [works, value, ownedOnly]);

    return (
        <div className="space-y-1">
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
            {loadError !== null && (
                <p className="text-[11px] text-danger" role="alert">
                    {loadError || tUi('listLoadFailed')}
                </p>
            )}
        </div>
    );
}
