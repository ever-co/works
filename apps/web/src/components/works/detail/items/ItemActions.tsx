'use client';

import React, { useState, useTransition, memo, useEffect } from 'react';
import { ItemData, Tag } from '@/lib/api/types-only';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
    removeItem,
    updateItem,
    captureScreenshot,
    checkItemHealth,
} from '@/app/actions/dashboard/items';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import {
    Loader2,
    MoreVertical,
    Trash2,
    SlidersHorizontal,
    Camera,
    ShieldAlert,
    Link2,
    FileText,
    CircleDollarSign,
    Pencil,
    Tags as TagsIcon,
} from 'lucide-react';
import type { FieldNumber } from '@/lib/hooks/use-number-value';
import { parseItemDisplayOrder } from '@/lib/works/item-display-order.shared';
import { useItemsContext } from './ItemsContext';
import { ScreenshotProviderDialog } from './ScreenshotProviderDialog';
import { EditDetailsDialog } from './EditDetailsDialog';
import { FieldSetByHand, fieldsSetByHandIn } from './FieldSetByHand';
import { MarkdownBodyField } from './MarkdownBodyField';
import { PriceField } from './PriceField';
import { TagsField, withTag } from './TagsField';
import { ToggleRow } from './ToggleRow';

type ItemActionsProps = {
    item: ItemData;
    onDelete?: () => void;
    onUpdate?: (item: Partial<ItemData>) => void;
};

export const ItemActions = memo(function ItemActions({
    item,
    onDelete,
    onUpdate,
}: ItemActionsProps) {
    const t = useTranslations('dashboard.workDetail.items');
    const { workId, screenshotProviders, activeScreenshotProvider, hasPrice } = useItemsContext();
    const [isDetailsDialogOpen, setIsDetailsDialogOpen] = useState(false);
    const [isDisplayDialogOpen, setIsDisplayDialogOpen] = useState(false);
    const [isTagsDialogOpen, setIsTagsDialogOpen] = useState(false);
    const [isPriceDialogOpen, setIsPriceDialogOpen] = useState(false);
    const [isContentDialogOpen, setIsContentDialogOpen] = useState(false);
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
    const [isScreenshotDialogOpen, setIsScreenshotDialogOpen] = useState(false);
    const [isCapturingScreenshot, setIsCapturingScreenshot] = useState(false);
    const [isCheckingHealth, setIsCheckingHealth] = useState(false);
    const [isApplyingSuggestedSource, setIsApplyingSuggestedSource] = useState(false);
    const [selectedScreenshotProvider, setSelectedScreenshotProvider] = useState<string | null>(
        null,
    );
    const suggestedSourceUrl =
        item.source_validation?.suggested_source_url &&
        item.source_validation.suggested_source_url !== item.source_url
            ? item.source_validation.suggested_source_url
            : null;
    // A post, page or article without a link of its own holds the path of its page on the
    // Work's site: there is no outside page to check or to photograph.
    const hasOutsideSource = Boolean(item.source_url) && !item.source_url.startsWith('/');

    useEffect(() => {
        if (!isScreenshotDialogOpen) {
            return;
        }

        const initialProvider =
            screenshotProviders.find(
                (provider) => provider.id === activeScreenshotProvider?.id && provider.configured,
            )?.id ??
            screenshotProviders.find((provider) => provider.configured)?.id ??
            null;

        setSelectedScreenshotProvider((current) =>
            current &&
            screenshotProviders.some((provider) => provider.id === current && provider.configured)
                ? current
                : initialProvider,
        );
    }, [activeScreenshotProvider, isScreenshotDialogOpen, screenshotProviders]);

    const handleCaptureScreenshot = async (providerOverride?: string) => {
        if (!item.source_url) {
            toast.error(t('screenshot.noSourceUrl', { defaultValue: 'No source URL available' }));
            return;
        }

        setIsCapturingScreenshot(true);
        try {
            const result = await captureScreenshot(item.source_url, {
                workId,
                providerOverride,
            });

            if (result.success && result.imageUrl) {
                // Update the item's images with the new screenshot
                const currentImages = item.images || [];
                if (!currentImages.includes(result.imageUrl)) {
                    onUpdate?.({
                        images: [result.imageUrl, ...currentImages],
                    });
                }
                toast.success(
                    result.message ||
                        t('screenshot.success', { defaultValue: 'Screenshot captured' }),
                );
            } else {
                toast.error(
                    result.error ||
                        t('screenshot.failed', { defaultValue: 'Failed to capture screenshot' }),
                );
            }
        } catch (error) {
            toast.error(t('screenshot.error', { defaultValue: 'Screenshot capture error' }));
        } finally {
            setIsCapturingScreenshot(false);
        }
    };

    const handleOpenScreenshotDialog = () => {
        if (!item.source_url) {
            toast.error(t('screenshot.noSourceUrl'));
            return;
        }

        setIsScreenshotDialogOpen(true);
    };

    const handleConfirmCaptureScreenshot = async () => {
        if (!selectedScreenshotProvider) {
            toast.error(t('screenshot.providerRequired'));
            return;
        }

        setIsScreenshotDialogOpen(false);
        await handleCaptureScreenshot(selectedScreenshotProvider);
    };

    const handleCheckHealth = async () => {
        if (!item.slug) {
            return;
        }

        setIsCheckingHealth(true);
        try {
            const result = await checkItemHealth(workId, item.slug);

            if (result.status === 'success' && result.item) {
                onUpdate?.(result.item);
                toast.success(result.message || t('sourceValidation.checkCompleted'));
            } else {
                toast.error(result.message || t('sourceValidation.checkFailed'));
            }
        } catch (error) {
            toast.error(t('sourceValidation.checkFailed'));
        } finally {
            setIsCheckingHealth(false);
        }
    };

    const handleUseSuggestedSource = async () => {
        if (!item.slug || !suggestedSourceUrl) {
            return;
        }

        setIsApplyingSuggestedSource(true);
        try {
            const result = await updateItem(workId, {
                item_slug: item.slug,
                source_url: suggestedSourceUrl,
            });

            if (result.status === 'success') {
                onUpdate?.({
                    source_url: suggestedSourceUrl,
                    health: { status: 'unchecked' },
                    source_validation: undefined,
                    ...fieldsSetByHandIn(result),
                });
                toast.success(result.message || t('sourceValidation.suggestedSourceApplied'));
            } else {
                toast.error(result.message || t('sourceValidation.failedToUseSuggestedSource'));
            }
        } catch (error) {
            toast.error(t('sourceValidation.failedToUseSuggestedSource'));
        } finally {
            setIsApplyingSuggestedSource(false);
        }
    };

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        variant="ghost"
                        size="sm"
                        disabled={
                            isCapturingScreenshot || isCheckingHealth || isApplyingSuggestedSource
                        }
                    >
                        {isCapturingScreenshot || isCheckingHealth || isApplyingSuggestedSource ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                            <MoreVertical className="w-4 h-4" />
                        )}
                    </Button>
                </DropdownMenuTrigger>

                <DropdownMenuContent
                    align="end"
                    className="w-48 dark:bg-zinc-950 bg-card border border-white/10 shadow-xl rounded-lg p-1"
                >
                    <DropdownMenuItem
                        onClick={() => setIsDetailsDialogOpen(true)}
                        className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-text dark:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10 hover:text-text dark:hover:text-white focus:bg-black/5 dark:focus:bg-white/10 transition-colors"
                    >
                        <Pencil className="w-4 h-4" />
                        {t('editDetails.title')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        onClick={() => setIsDisplayDialogOpen(true)}
                        className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-text dark:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10 hover:text-text dark:hover:text-white focus:bg-black/5 dark:focus:bg-white/10 transition-colors"
                    >
                        <SlidersHorizontal className="w-4 h-4" />
                        {t('editDisplay', { defaultValue: 'Edit display' })}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        onClick={() => setIsTagsDialogOpen(true)}
                        className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-text dark:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10 hover:text-text dark:hover:text-white focus:bg-black/5 dark:focus:bg-white/10 transition-colors"
                    >
                        <TagsIcon className="w-4 h-4" />
                        {t('editTags')}
                    </DropdownMenuItem>
                    {hasPrice && (
                        <DropdownMenuItem
                            onClick={() => setIsPriceDialogOpen(true)}
                            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-text dark:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10 hover:text-text dark:hover:text-white focus:bg-black/5 dark:focus:bg-white/10 transition-colors"
                        >
                            <CircleDollarSign className="w-4 h-4" />
                            {t('price.edit')}
                        </DropdownMenuItem>
                    )}

                    <DropdownMenuItem
                        onClick={() => setIsContentDialogOpen(true)}
                        className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-text dark:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10 hover:text-text dark:hover:text-white focus:bg-black/5 dark:focus:bg-white/10 transition-colors"
                    >
                        <FileText className="w-4 h-4" />
                        {t('editContent', { defaultValue: 'Edit content' })}
                    </DropdownMenuItem>
                    {hasOutsideSource && (
                        <DropdownMenuItem
                            onClick={handleCheckHealth}
                            disabled={isCheckingHealth}
                            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-text dark:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10 hover:text-text dark:hover:text-white focus:bg-black/5 dark:focus:bg-white/10 transition-colors"
                        >
                            {isCheckingHealth ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <ShieldAlert className="w-4 h-4" />
                            )}
                            {t('sourceValidation.recheckSource')}
                        </DropdownMenuItem>
                    )}
                    {suggestedSourceUrl && (
                        <DropdownMenuItem
                            onClick={handleUseSuggestedSource}
                            disabled={isApplyingSuggestedSource}
                            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-text dark:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10 hover:text-text dark:hover:text-white focus:bg-black/5 dark:focus:bg-white/10 transition-colors"
                        >
                            {isApplyingSuggestedSource ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <Link2 className="w-4 h-4" />
                            )}
                            {t('sourceValidation.useSuggestedSource')}
                        </DropdownMenuItem>
                    )}
                    {hasOutsideSource && screenshotProviders.length > 0 && (
                        <DropdownMenuItem
                            onClick={handleOpenScreenshotDialog}
                            disabled={isCapturingScreenshot}
                            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-text dark:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10 hover:text-text dark:hover:text-white focus:bg-black/5 dark:focus:bg-white/10 transition-colors"
                        >
                            {isCapturingScreenshot ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <Camera className="w-4 h-4" />
                            )}
                            {t('captureScreenshot', { defaultValue: 'Capture screenshot' })}
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                        onClick={() => setIsDeleteDialogOpen(true)}
                        className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-red-400 hover:bg-red-500/15 hover:text-red-300 focus:bg-red-500/15 transition-colors"
                    >
                        <Trash2 className="w-4 h-4" />
                        {t('delete')}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>

            {isDetailsDialogOpen && (
                <EditDetailsDialog
                    onClose={() => setIsDetailsDialogOpen(false)}
                    item={item}
                    onUpdate={onUpdate}
                />
            )}

            <DisplayDialog
                open={isDisplayDialogOpen}
                onOpenChange={setIsDisplayDialogOpen}
                item={item}
                workId={workId}
                onUpdate={onUpdate}
            />

            {isTagsDialogOpen && (
                <TagsDialog
                    onClose={() => setIsTagsDialogOpen(false)}
                    item={item}
                    workId={workId}
                    onUpdate={onUpdate}
                />
            )}

            {isPriceDialogOpen && (
                <PriceDialog
                    onClose={() => setIsPriceDialogOpen(false)}
                    item={item}
                    workId={workId}
                    onUpdate={onUpdate}
                />
            )}

            <EditContentDialog
                open={isContentDialogOpen}
                onOpenChange={setIsContentDialogOpen}
                item={item}
                workId={workId}
                onUpdate={onUpdate}
            />

            <ScreenshotProviderDialog
                open={isScreenshotDialogOpen}
                onOpenChange={setIsScreenshotDialogOpen}
                providers={screenshotProviders}
                selectedProvider={selectedScreenshotProvider}
                onSelectedProviderChange={setSelectedScreenshotProvider}
                onConfirm={handleConfirmCaptureScreenshot}
                isSubmitting={isCapturingScreenshot}
            />

            <DeleteDialog
                open={isDeleteDialogOpen}
                onOpenChange={setIsDeleteDialogOpen}
                item={item}
                workId={workId}
                onDeleted={onDelete}
            />
        </>
    );
});

type DisplayDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    item: ItemData;
    workId: string;
    onUpdate?: (item: Partial<ItemData>) => void;
};

const DisplayDialog = ({ open, onOpenChange, item, workId, onUpdate }: DisplayDialogProps) => {
    const t = useTranslations('dashboard.workDetail.items');
    const [featured, setFeatured] = useState<boolean>(!!item.featured);
    const [order, setOrder] = useState<FieldNumber>(item.order ?? null);
    const [createPr, setCreatePr] = useState<boolean>(false);
    const [isSubmitting, startTransition] = useTransition();
    // The API takes a whole number of 0 or more (`@IsInt() @Min(0)`); say so
    // here instead of sending -1 or 1.5 and showing its raw 400.
    const orderInput = parseItemDisplayOrder(order);
    const orderError = orderInput.ok ? undefined : t('orderInvalid');

    const handleSubmit = () => {
        if (!orderInput.ok) return;
        const parsedOrder = orderInput.value;
        startTransition(async () => {
            try {
                const result = await updateItem(workId, {
                    item_slug: item.slug!,
                    featured,
                    order: parsedOrder,
                    create_pull_request: createPr,
                });

                if (result.status === 'success') {
                    toast.success(result.message || t('updateSuccess'));
                    onUpdate?.({
                        featured,
                        order: parsedOrder,
                        ...fieldsSetByHandIn(result),
                    });
                    onOpenChange(false);
                } else {
                    toast.error(result.message || t('updateFailed'));
                }
            } catch (error) {
                toast.error(t('updateError'));
            }
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>
                        {t('editDisplay', { defaultValue: 'Edit display' })}: {item.name}
                    </DialogTitle>
                    <DialogDescription>
                        {t('editDisplayDescription', {
                            defaultValue: 'Toggle featured status and set display order.',
                        })}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    <FieldSetByHand item={item} field="featured">
                        <ToggleRow
                            label={t('addModal.featured')}
                            description={t('addModal.featuredHelp')}
                            checked={featured}
                            onChange={setFeatured}
                        />
                    </FieldSetByHand>

                    <FieldSetByHand item={item} field="order">
                        <div className="space-y-2">
                            <label className="text-sm font-medium text-text dark:text-text-dark">
                                {t('orderLabel', { defaultValue: 'Display order (optional)' })}
                            </label>
                            <NumberInput
                                min={0}
                                isWhole
                                value={order}
                                onChange={setOrder}
                                placeholder="0"
                                error={orderError}
                                aria-invalid={orderError ? true : undefined}
                            />
                            <p className="text-xs text-text-secondary dark:text-text-secondary-dark">
                                {t('orderHelp', {
                                    defaultValue:
                                        'Lower numbers appear first within featured/non-featured items.',
                                })}
                            </p>
                        </div>
                    </FieldSetByHand>

                    <ToggleRow
                        label={t('createPRLabel', { defaultValue: 'Create Pull Request' })}
                        description={t('createPRHelp', {
                            defaultValue:
                                'If enabled, changes are proposed via PR instead of direct commit.',
                        })}
                        checked={createPr}
                        onChange={setCreatePr}
                    />
                </div>

                <DialogFooter>
                    <Button
                        variant="secondary"
                        onClick={() => onOpenChange(false)}
                        disabled={isSubmitting}
                    >
                        {t('addModal.cancel')}
                    </Button>
                    <Button
                        onClick={handleSubmit}
                        disabled={isSubmitting || !orderInput.ok}
                        loading={isSubmitting}
                    >
                        {t('updateItem', { defaultValue: 'Update item' })}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

function tagNameOf(tag: unknown): string {
    if (typeof tag !== 'object' || tag === null) {
        return String(tag ?? '').trim();
    }
    const { id, name } = tag as Partial<Tag>;
    return String(name || id || '').trim();
}

/** Somebody can also write the tags of an item by hand, so they come in any form YAML allows. */
function tagNamesOf(item: ItemData): string[] {
    const stored: unknown = item.tags ?? [];
    const tags: unknown[] = Array.isArray(stored) ? stored : [stored];
    const names = tags.map(tagNameOf).filter((name) => name !== '');
    return [...new Set(names)];
}

type TagsDialogProps = {
    onClose: () => void;
    item: ItemData;
    workId: string;
    onUpdate?: (item: Partial<ItemData>) => void;
};

const TagsDialog = ({ onClose, item, workId, onUpdate }: TagsDialogProps) => {
    const t = useTranslations('dashboard.workDetail.items');
    const [currentTags] = useState<string[]>(() => tagNamesOf(item));
    const [tags, setTags] = useState<string[]>(currentTags);
    const [tagInput, setTagInput] = useState('');
    const [createPr, setCreatePr] = useState(false);
    const [isSubmitting, startTransition] = useTransition();

    const handleAddTag = () => {
        setTags(withTag(tags, tagInput));
        setTagInput('');
    };

    const handleRemoveTag = (tag: string) => {
        setTags(tags.filter((other) => other !== tag));
    };

    const handleSubmit = () => {
        // A tag that was typed and not added yet is meant to be there
        const editedTags = withTag(tags, tagInput);
        const isUnchanged = editedTags.join('\n') === currentTags.join('\n');
        if (isUnchanged) {
            onClose();
            return;
        }
        startTransition(async () => {
            try {
                const result = await updateItem(workId, {
                    item_slug: item.slug!,
                    tags: editedTags,
                    create_pull_request: createPr,
                });
                if (result.status !== 'success') {
                    toast.error(result.message || t('updateFailed'));
                    return;
                }
                if (createPr) {
                    toast.success(result.message || t('updateSuccess'));
                } else {
                    toast.success(t('updateSuccess'));
                    onUpdate?.({ tags: editedTags, ...fieldsSetByHandIn(result) });
                }
                onClose();
            } catch (error) {
                toast.error(t('updateError'));
            }
        });
    };

    return (
        <Dialog open onOpenChange={onClose}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>
                        {t('editTags')}: {item.name}
                    </DialogTitle>
                    <DialogDescription>{t('editTagsDescription')}</DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    <FieldSetByHand item={item} field="tags">
                        <TagsField
                            tags={tags}
                            tagInput={tagInput}
                            setTagInput={setTagInput}
                            onAddTag={handleAddTag}
                            onRemoveTag={handleRemoveTag}
                            isPending={isSubmitting}
                        />
                    </FieldSetByHand>

                    <ToggleRow
                        label={t('createPRLabel')}
                        description={t('createPRHelp')}
                        checked={createPr}
                        onChange={setCreatePr}
                    />
                </div>

                <DialogFooter>
                    <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
                        {t('addModal.cancel')}
                    </Button>
                    <Button onClick={handleSubmit} disabled={isSubmitting} loading={isSubmitting}>
                        {t('updateItem')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

type PriceDialogProps = {
    onClose: () => void;
    item: ItemData;
    workId: string;
    onUpdate?: (item: Partial<ItemData>) => void;
};

const PriceDialog = ({ onClose, item, workId, onUpdate }: PriceDialogProps) => {
    const t = useTranslations('dashboard.workDetail.items');
    const currentPrice = String(item.price ?? '');
    const [price, setPrice] = useState(currentPrice);
    const [createPr, setCreatePr] = useState(false);
    const [isSubmitting, startTransition] = useTransition();

    const handleSubmit = () => {
        const editedPrice = price.trim();
        if (editedPrice === currentPrice) {
            onClose();
            return;
        }
        startTransition(async () => {
            try {
                const result = await updateItem(workId, {
                    item_slug: item.slug!,
                    price: editedPrice || null,
                    create_pull_request: createPr,
                });
                if (result.status !== 'success') {
                    toast.error(result.message || t('updateFailed'));
                    return;
                }
                if (createPr) {
                    toast.success(result.message || t('updateSuccess'));
                } else {
                    toast.success(t('updateSuccess'));
                    onUpdate?.({
                        price: editedPrice || undefined,
                        ...fieldsSetByHandIn(result),
                    });
                }
                onClose();
            } catch (error) {
                toast.error(t('updateError'));
            }
        });
    };

    return (
        <Dialog open onOpenChange={onClose}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>
                        {t('price.edit')}: {item.name}
                    </DialogTitle>
                    <DialogDescription>{t('price.editDescription')}</DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    <FieldSetByHand item={item} field="price">
                        <PriceField value={price} onChange={setPrice} disabled={isSubmitting} />
                    </FieldSetByHand>

                    <ToggleRow
                        label={t('createPRLabel')}
                        description={t('createPRHelp')}
                        checked={createPr}
                        onChange={setCreatePr}
                    />
                </div>

                <DialogFooter>
                    <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
                        {t('addModal.cancel')}
                    </Button>
                    <Button onClick={handleSubmit} disabled={isSubmitting} loading={isSubmitting}>
                        {t('updateItem')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

type EditContentDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    item: ItemData;
    workId: string;
    onUpdate?: (item: Partial<ItemData>) => void;
};

const EditContentDialog = (props: EditContentDialogProps) => {
    // Mount a fresh body when the dialog opens so the textarea reflects the
    // current item.markdown; closing then reopening starts the buffer over.
    // Wrapper kept thin so the inner component owns all React state.
    return props.open ? <EditContentDialogInner {...props} /> : null;
};

const EditContentDialogInner = ({
    open,
    onOpenChange,
    item,
    workId,
    onUpdate,
}: EditContentDialogProps) => {
    const t = useTranslations('dashboard.workDetail.items');
    const [markdown, setMarkdown] = useState<string>(item.markdown ?? '');
    const [createPr, setCreatePr] = useState<boolean>(false);
    const [isSubmitting, startTransition] = useTransition();

    const handleSubmit = () => {
        if (markdown === (item.markdown ?? '')) {
            // Nothing changed — close without a no-op commit.
            onOpenChange(false);
            return;
        }

        startTransition(async () => {
            try {
                const result = await updateItem(workId, {
                    item_slug: item.slug!,
                    markdown,
                    create_pull_request: createPr,
                });

                if (result.status === 'success') {
                    toast.success(
                        result.message ||
                            t('editContentSuccess', { defaultValue: 'Item content updated.' }),
                    );
                    onUpdate?.({ markdown, ...fieldsSetByHandIn(result) });
                    onOpenChange(false);
                } else {
                    toast.error(
                        result.message ||
                            t('editContentFailed', {
                                defaultValue: 'Failed to update item content.',
                            }),
                    );
                }
            } catch (error) {
                toast.error(
                    t('editContentError', {
                        defaultValue: 'An error occurred while updating item content.',
                    }),
                );
            }
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>
                        {t('editContent', { defaultValue: 'Edit content' })}: {item.name}
                    </DialogTitle>
                    <DialogDescription>
                        {t('editContentDescription', {
                            defaultValue:
                                'Edit the long-form markdown body for this item. Written to <slug>.md in the data repository.',
                        })}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    <FieldSetByHand item={item} field="markdown">
                        <MarkdownBodyField
                            value={markdown}
                            onChange={setMarkdown}
                            disabled={isSubmitting}
                            rows={14}
                        />
                    </FieldSetByHand>

                    <ToggleRow
                        label={t('createPRLabel', { defaultValue: 'Create Pull Request' })}
                        description={t('createPRHelp', {
                            defaultValue:
                                'If enabled, changes are proposed via PR instead of direct commit.',
                        })}
                        checked={createPr}
                        onChange={setCreatePr}
                    />
                </div>

                <DialogFooter>
                    <Button
                        variant="secondary"
                        onClick={() => onOpenChange(false)}
                        disabled={isSubmitting}
                    >
                        {t('addModal.cancel')}
                    </Button>
                    <Button onClick={handleSubmit} disabled={isSubmitting} loading={isSubmitting}>
                        {t('updateItem', { defaultValue: 'Update item' })}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

type DeleteDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    item: ItemData;
    workId: string;
    onDeleted?: () => void;
};

const DeleteDialog = ({ open, onOpenChange, item, workId, onDeleted }: DeleteDialogProps) => {
    const t = useTranslations('dashboard.workDetail.items');
    const [reason, setReason] = useState('');
    const [createPr, setCreatePr] = useState(false);
    const [isDeleting, startTransition] = useTransition();

    const handleDelete = () => {
        startTransition(async () => {
            try {
                const result = await removeItem(workId, item.slug!, {
                    reason: reason || undefined,
                    create_pull_request: createPr,
                });

                if (result.status === 'success') {
                    toast.success(result.message || t('deleteSuccess'));
                    onDeleted?.();
                    onOpenChange(false);
                } else {
                    toast.error(result.message || t('deleteFailed'));
                }
            } catch (error) {
                toast.error(t('deleteError'));
            }
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>
                        {t('deleteDialogTitle', { defaultValue: 'Delete item' })}: {item.name}
                    </DialogTitle>
                    <DialogDescription>
                        {t('deleteDialogDescription', {
                            name: item.name,
                            defaultValue: `This will remove ${item.name} from the repository.`,
                        })}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    <ToggleRow
                        label={t('createPRLabel', { defaultValue: 'Create Pull Request' })}
                        description={t('createPRHelp', {
                            defaultValue:
                                'If enabled, deletion will be submitted as a PR instead of direct commit.',
                        })}
                        checked={createPr}
                        onChange={setCreatePr}
                    />

                    <div className="space-y-2">
                        <label className="text-sm font-medium text-text dark:text-text-dark">
                            {t('reasonLabel', { defaultValue: 'Reason (optional)' })}
                        </label>
                        <Input
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder={t('reasonPlaceholder', {
                                defaultValue: 'Why are you removing this item?',
                            })}
                        />
                    </div>
                </div>

                <DialogFooter>
                    <Button
                        variant="secondary"
                        onClick={() => onOpenChange(false)}
                        disabled={isDeleting}
                    >
                        {t('addModal.cancel')}
                    </Button>
                    <Button variant="danger" loading={isDeleting} onClick={handleDelete}>
                        {t('confirmDelete', { defaultValue: 'Delete item' })}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};
