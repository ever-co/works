'use client';

import { memo, KeyboardEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils/cn';

/** The longest tag the API takes. */
const MAX_TAG_LENGTH = 50;

/** The tags with the typed one added, unless nothing was typed or it is there already. */
export function withTag(tags: string[], typed: string): string[] {
    const tag = typed.trim();
    if (tag === '' || tags.includes(tag)) {
        return tags;
    }
    return [...tags, tag];
}

interface TagsFieldProps {
    tags: string[];
    tagInput: string;
    setTagInput: (value: string) => void;
    onAddTag: () => void;
    onRemoveTag: (tag: string) => void;
    isPending: boolean;
}

/** The tags of an item as chips, and a field to add one. */
export const TagsField = memo(function TagsField({
    tags,
    tagInput,
    setTagInput,
    onAddTag,
    onRemoveTag,
    isPending,
}: TagsFieldProps) {
    const t = useTranslations('dashboard.workDetail.items.addModal');
    const tTags = useTranslations('dashboard.workDetail.items.taxonomy.tags');

    return (
        <div className="space-y-2">
            <label className="text-sm font-medium text-text dark:text-text-dark">{t('tags')}</label>
            <div className="flex gap-2">
                <Input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e: KeyboardEvent) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            onAddTag();
                        }
                    }}
                    placeholder={t('tagPlaceholder')}
                    aria-label={t('tags')}
                    maxLength={MAX_TAG_LENGTH}
                    variant="form"
                    className="flex-1"
                    disabled={isPending}
                />
                <Button
                    type="button"
                    variant="secondary"
                    onClick={onAddTag}
                    disabled={isPending || !tagInput.trim()}
                    aria-label={tTags('add')}
                >
                    <Plus className="w-4 h-4" />
                </Button>
            </div>
            {tags.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                    {tags.map((tag) => (
                        <span
                            key={tag}
                            className={cn(
                                'inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs',
                                'bg-primary/10 dark:bg-primary-dark/10',
                                'text-primary dark:text-primary-dark',
                            )}
                        >
                            {tag}
                            <button
                                type="button"
                                onClick={() => onRemoveTag(tag)}
                                disabled={isPending}
                                aria-label={t('removeTag', { tag })}
                                className="hover:opacity-70"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
});
