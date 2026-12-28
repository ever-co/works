'use client';

import React, { useState, useTransition, useCallback, memo } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { addItem } from '@/app/actions/dashboard/items';
import { Loader2, Plus } from 'lucide-react';
import { AddItemForm, ItemFormData } from './AddItemForm';
import { ItemData } from '@/lib/api/types-only';
import { filledList } from '@/lib/utils/filled-list';
import { slugFromName } from '@/lib/works/work-slug.shared';
import { slugPrefixOf, type SiteEntry } from './site-entry';

interface AddItemModalProps {
    workId: string;
    /** Set when the items are pages of the Work's own site: then no source link is asked for. */
    entry?: SiteEntry | null;
    categories: string[];
    isOpen: boolean;
    onClose: () => void;
    onItemAdded?: (item: ItemData) => void;
}

function useModalLabels(entry: SiteEntry | null) {
    const tItem = useTranslations('dashboard.workDetail.items.addModal');
    const tEntry = useTranslations('dashboard.workDetail.items.addEntry');
    if (entry === null) {
        return { title: tItem('title'), submit: tItem('addItem') };
    }
    return { title: tEntry(`${entry}.title`), submit: tEntry(`${entry}.submit`) };
}

export const AddItemModal = memo(function AddItemModal({
    workId,
    entry = null,
    categories,
    isOpen,
    onClose,
    onItemAdded,
}: AddItemModalProps) {
    const t = useTranslations('dashboard.workDetail.items.addModal');
    const labels = useModalLabels(entry);
    const [isPending, startTransition] = useTransition();
    const [updateWithPR, setUpdateWithPR] = useState(false);

    const [formData, setFormData] = useState<ItemFormData>({
        name: '',
        description: '',
        source_url: '',
        categories: [],
        tags: [],
        price: '',
        featured: false,
        pay_and_publish_now: true,
        slug: '',
        brand: '',
        brand_logo_url: '',
        images: [],
        collection: '',
        markdown: '',
    });

    const handleSubmit = useCallback(
        (e: React.FormEvent) => {
            e.preventDefault();

            const isMissingText = !formData.name || !formData.description;
            const isMissingLink = entry === null && !formData.source_url;
            if (isMissingText || isMissingLink) {
                toast.error(t('errors.requiredFields'));
                return;
            }

            const hasNoCategory = formData.categories.length === 0;
            if (hasNoCategory) {
                toast.error(t('categoriesRequired'));
                return;
            }

            const slugPrefix = slugPrefixOf(entry);

            startTransition(async () => {
                try {
                    const submitData = {
                        name: formData.name,
                        description: formData.description,
                        source_url: formData.source_url || undefined,
                        category: formData.categories[0] ?? '',
                        categories: formData.categories,
                        tags: filledList(formData.tags),
                        price: formData.price.trim() || undefined,
                        featured: formData.featured || undefined,
                        // If user wants to create PR, disable pay_and_publish_now to avoid auto-merge
                        pay_and_publish_now: updateWithPR ? false : formData.pay_and_publish_now,
                        slug: formData.slug || slugFromName(formData.name, slugPrefix),
                        brand: formData.brand || undefined,
                        brand_logo_url: formData.brand_logo_url || undefined,
                        images: filledList(formData.images),
                        collection: formData.collection || undefined,
                        markdown: formData.markdown.trim() ? formData.markdown : undefined,
                        // Pass the create_pull_request flag to the backend
                        create_pull_request: updateWithPR,
                    };

                    const result = await addItem(workId, submitData);

                    if (result.status === 'success') {
                        toast.success(result.message || t('success'));

                        // An item in a pull request is not in the Work before the merge
                        const waitsForMerge = Boolean(result.pr_number) && !result.auto_merged;
                        if (result.item && onItemAdded && !waitsForMerge) {
                            onItemAdded(result.item);
                        }

                        onClose();

                        // Reset form
                        setFormData({
                            name: '',
                            description: '',
                            source_url: '',
                            categories: [],
                            tags: [],
                            price: '',
                            featured: false,
                            pay_and_publish_now: true,
                            slug: '',
                            brand: '',
                            brand_logo_url: '',
                            images: [],
                            collection: '',
                            markdown: '',
                        });
                    } else {
                        toast.error(result.message || t('failed'));
                    }
                } catch (error) {
                    toast.error(t('error'));
                }
            });
        },
        [formData, workId, entry, onClose, onItemAdded, t, updateWithPR],
    );

    return (
        <Dialog open={isOpen} onOpenChange={onClose}>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>{labels.title}</DialogTitle>
                </DialogHeader>

                <form onSubmit={handleSubmit}>
                    <AddItemForm
                        entry={entry}
                        categories={categories}
                        formData={formData}
                        setFormData={setFormData}
                        updateWithPR={updateWithPR}
                        setUpdateWithPR={setUpdateWithPR}
                        isPending={isPending}
                    />

                    {/* Actions */}
                    <div className="flex justify-end gap-3 pt-4 mt-4 border-t border-border dark:border-border-dark">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={onClose}
                            disabled={isPending}
                        >
                            {t('cancel')}
                        </Button>
                        <Button type="submit" variant="primary" disabled={isPending}>
                            {isPending ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin me-2" />
                                    {t('adding')}
                                </>
                            ) : (
                                <>
                                    <Plus className="w-4 h-4 me-2" />
                                    {labels.submit}
                                </>
                            )}
                        </Button>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
});
