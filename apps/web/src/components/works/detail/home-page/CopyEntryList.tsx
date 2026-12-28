'use client';

import { useRef } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { WORK_SITE_CONTENT_LIMITS } from '@ever-works/contracts/api';
import { Button } from '@/components/ui/button';
import { CopyFields } from './CopyFields';
import type { CopyList } from './home-page-sections';
import { newEntry, type CopyProblems, type CopyValues, type DraftEntry } from './home-page-draft';

function moved(entries: DraftEntry[], from: number, to: number): DraftEntry[] {
    const next = [...entries];
    const [entry] = next.splice(from, 1);
    next.splice(to, 0, entry);
    return next;
}

/** An added feature gets an icon, so that it does not stand out next to the generated ones. */
function blankValues({ entry }: CopyList): CopyValues {
    if (entry === 'feature') {
        return { icon: 'Sparkles' };
    }
    return {};
}

/** The entries of a section, such as its plans: add, remove, move and edit them. */
export function CopyEntryList({
    list,
    entries,
    path,
    problems,
    isReadOnly,
    onChange,
}: {
    list: CopyList;
    entries: DraftEntry[];
    path: string;
    problems: CopyProblems;
    isReadOnly: boolean;
    onChange: (entries: DraftEntry[]) => void;
}) {
    const t = useTranslations('dashboard.workDetail.homePage');
    const addButton = useRef<HTMLButtonElement>(null);
    const isFull = entries.length >= WORK_SITE_CONTENT_LIMITS.entries;

    const edit = (index: number, values: CopyValues) => {
        const next = [...entries];
        next[index] = { ...entries[index], values };
        onChange(next);
    };
    const remove = (index: number) => {
        onChange(entries.filter((_, at) => at !== index));
        addButton.current?.focus();
    };

    return (
        <div className="space-y-3">
            <ol className="space-y-3">
                {entries.map((entry, index) => {
                    const name = t(`entries.${list.entry}`, { number: index + 1 });
                    return (
                        <li
                            key={entry.key}
                            aria-label={name}
                            className="rounded-lg border border-card-border p-4 dark:border-border-secondary-dark"
                        >
                            <div className="mb-3 flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-text-secondary dark:text-text-secondary-dark">
                                    {name}
                                </span>
                                {!isReadOnly && (
                                    <div className="flex items-center gap-1">
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            aria-label={t('actions.moveUp', { name })}
                                            disabled={index === 0}
                                            onClick={() =>
                                                onChange(moved(entries, index, index - 1))
                                            }
                                        >
                                            <ArrowUp className="h-4 w-4" aria-hidden="true" />
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            aria-label={t('actions.moveDown', { name })}
                                            disabled={index === entries.length - 1}
                                            onClick={() =>
                                                onChange(moved(entries, index, index + 1))
                                            }
                                        >
                                            <ArrowDown className="h-4 w-4" aria-hidden="true" />
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            aria-label={t('actions.remove', { name })}
                                            onClick={() => remove(index)}
                                        >
                                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                                        </Button>
                                    </div>
                                )}
                            </div>
                            <CopyFields
                                fields={list.fields}
                                values={entry.values}
                                path={`${path}.${index}`}
                                problems={problems}
                                isReadOnly={isReadOnly}
                                onChange={(values) => edit(index, values)}
                            />
                        </li>
                    );
                })}
            </ol>
            {!isReadOnly && (
                <Button
                    ref={addButton}
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="border border-border dark:border-border-dark"
                    disabled={isFull}
                    onClick={() => onChange([...entries, newEntry(blankValues(list))])}
                >
                    <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
                    {t(`actions.add.${list.entry}`)}
                </Button>
            )}
        </div>
    );
}
