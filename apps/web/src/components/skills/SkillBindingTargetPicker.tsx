'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Building2, Check, ChevronDown, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { loadBindingTargetOptionsAction } from '@/app/actions/skills';
import type { SkillBindingTargetType } from '@/lib/api/skills';

/**
 * FU-8 — searchable target picker. Replaces the raw UUID textbox with
 * a combobox that loads the user's own entities for the chosen
 * targetType: one input that shows the selected option and filters
 * the dropdown as you type (arrow keys + Enter to pick, Escape to
 * close). Tenant scope auto-fills (no picker needed); agent /
 * mission / idea / work load via the existing list endpoints.
 *
 * Falls back to a plain text input when the list endpoint isn't
 * available or returns nothing — operators with paginated lists
 * larger than the first page can still paste a UUID directly.
 */
export function SkillBindingTargetPicker({
    targetType,
    value,
    onChange,
    id = 'skill-binding-target',
}: {
    targetType: SkillBindingTargetType;
    value: string;
    onChange: (v: string) => void;
    /** Another id where a second picker sits on the same page. */
    id?: string;
}) {
    type Option = { id: string; label: string };
    const t = useTranslations('dashboard.skillsPage.detail.picker');
    const [options, setOptions] = useState<Option[]>([]);
    const [loading, setLoading] = useState(false);
    const [loadFailed, setLoadFailed] = useState(false);
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState(0);
    const listRef = useRef<HTMLUListElement | null>(null);
    // FU-8 review fix (greptile P2): stash `onChange` in a ref so the
    // effect doesn't re-fire (or worse, infinite-loop) when a parent
    // passes an inline arrow function. The effect should only re-run
    // on `targetType` changes — the callback identity is incidental.
    const onChangeRef = useRef(onChange);
    useEffect(() => {
        onChangeRef.current = onChange;
    }, [onChange]);

    useEffect(() => {
        setOpen(false);
        setQuery('');
        setActiveIndex(0);
        if (targetType === 'tenant') {
            setOptions([]);
            onChangeRef.current('');
            return;
        }
        let cancelled = false;
        setLoading(true);
        setLoadFailed(false);
        void (async () => {
            try {
                // FU-8 post-CI fix: route through a server action
                // instead of importing the server-only API clients
                // (`agentsAPI` / `missionsAPI` / `workProposalsAPI` /
                // `workAPI`) directly. Importing them here pulls
                // `import 'server-only'` into the client bundle and
                // breaks the Next.js build.
                const next = await loadBindingTargetOptionsAction(targetType);
                if (!cancelled) setOptions(next);
            } catch {
                if (!cancelled) setLoadFailed(true);
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [targetType]);

    // Keep the keyboard-highlighted option visible while arrowing
    // through a list longer than the dropdown's max height.
    useEffect(() => {
        listRef.current
            ?.querySelector('[data-active="true"]')
            ?.scrollIntoView({ block: 'nearest' });
    }, [activeIndex, open]);

    if (targetType === 'tenant') {
        return (
            <div className="flex items-center gap-1.5 h-8 px-2 rounded-lg border border-border/40 dark:border-border-dark/40 bg-surface-secondary/40 dark:bg-surface-secondary-dark/40 text-xs text-text-muted">
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                {t('workspaceWide')}
            </div>
        );
    }

    if (loadFailed || (!loading && options.length === 0)) {
        return (
            <Input
                id={id}
                variant="form"
                type="text"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={loadFailed ? t('pasteUuid') : t('noOptionsPasteUuid')}
                autoComplete="off"
                spellCheck={false}
                className="h-8 px-2 text-xs font-mono"
                data-testid={`${id}-picker`}
            />
        );
    }

    const normalized = query.trim().toLowerCase();
    const filtered =
        normalized.length === 0
            ? options
            : options.filter((o) => o.label.toLowerCase().includes(normalized));
    const selected = options.find((o) => o.id === value);

    const select = (o: Option) => {
        onChange(o.id);
        setOpen(false);
        setQuery('');
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!open) setOpen(true);
            else setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex((i) => Math.max(i - 1, 0));
        } else if (e.key === 'Enter') {
            if (open && filtered[activeIndex]) {
                e.preventDefault();
                select(filtered[activeIndex]);
            }
        } else if (e.key === 'Escape' && open) {
            // Handled here: a dialog around the picker stays open.
            e.preventDefault();
            setOpen(false);
        }
    };

    return (
        <div
            className="relative"
            onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
            }}
        >
            <Search className="absolute start-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-muted pointer-events-none" />
            <Input
                id={id}
                variant="form"
                type="text"
                role="combobox"
                aria-expanded={open}
                aria-controls={`${id}-listbox`}
                aria-autocomplete="list"
                autoComplete="off"
                spellCheck={false}
                value={open ? query : (selected?.label ?? '')}
                onFocus={() => {
                    setOpen(true);
                    setQuery('');
                    setActiveIndex(0);
                }}
                onChange={(e) => {
                    setQuery(e.target.value);
                    setOpen(true);
                    setActiveIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder={selected ? selected.label : t('searchPlaceholder')}
                className="h-8 ps-7 pe-7 text-xs"
                data-testid={`${id}-picker`}
            />
            <ChevronDown
                className={`absolute end-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-muted pointer-events-none transition-transform ${open ? 'rotate-180' : ''}`}
            />
            {open && (
                <ul
                    id={`${id}-listbox`}
                    role="listbox"
                    ref={listRef}
                    className="absolute z-50 mt-1 w-full max-h-56 overflow-auto rounded-lg border border-border dark:border-border-dark bg-surface dark:bg-surface-dark shadow-lg p-1"
                >
                    {loading ? (
                        <li className="px-2 py-1.5 text-xs text-text-muted">{t('loading')}</li>
                    ) : filtered.length === 0 ? (
                        <li className="px-2 py-1.5 text-xs text-text-muted">{t('noMatches')}</li>
                    ) : (
                        filtered.map((o, i) => (
                            <li key={o.id} role="option" aria-selected={o.id === value}>
                                <button
                                    type="button"
                                    data-active={i === activeIndex}
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => select(o)}
                                    onMouseEnter={() => setActiveIndex(i)}
                                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-start text-xs transition-colors ${
                                        i === activeIndex
                                            ? 'bg-surface-secondary dark:bg-surface-secondary-dark text-text dark:text-text-dark'
                                            : 'text-text-secondary dark:text-text-secondary-dark'
                                    }`}
                                >
                                    <span dir="auto" className="truncate">
                                        {o.label}
                                    </span>
                                    {o.id === value && (
                                        <Check className="w-3.5 h-3.5 shrink-0 text-success" />
                                    )}
                                </button>
                            </li>
                        ))
                    )}
                </ul>
            )}
        </div>
    );
}
