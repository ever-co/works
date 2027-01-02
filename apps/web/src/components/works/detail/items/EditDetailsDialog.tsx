'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { updateItem } from '@/app/actions/dashboard/items';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { ItemData } from '@/lib/api/types-only';
import { CategoriesField } from './CategoriesField';
import { CollectionField } from './CollectionField';
import { FieldSetByHand, fieldsSetByHandIn } from './FieldSetByHand';
import { ImagesField } from './ImagesField';
import {
    changedItemDetails,
    isHttpUrl,
    itemDetailsForm,
    itemDetailsProblems,
    itemWithDetails,
    type ItemDetailsForm,
} from './item-details-form';
import { useItemFieldWords } from './item-words';
import { useItemsContext } from './ItemsContext';
import { ToggleRow } from './ToggleRow';

const NAME_LENGTH = 200;
const DESCRIPTION_LENGTH = 5000;

type EditDetailsDialogProps = {
    onClose: () => void;
    item: ItemData;
    onUpdate?: (item: Partial<ItemData>) => void;
};

/** The fields of the dialog in one sentence. A Work without collections has no field for them. */
function WhatToCorrect() {
    const t = useTranslations('dashboard.workDetail.items.editDetails');
    const { collections = [] } = useItemsContext();

    if (collections.length === 0) {
        return <DialogDescription>{t('description')}</DialogDescription>;
    }
    return <DialogDescription>{t('descriptionWithCollection')}</DialogDescription>;
}

/** Everything a card shows about an item, except its tags and its page text, which have their own dialogs. */
export function EditDetailsDialog({ onClose, item, onUpdate }: EditDetailsDialogProps) {
    const t = useTranslations('dashboard.workDetail.items');
    const { workId, categoryChoices, itemsName = 'items' } = useItemsContext();
    const labels = useItemFieldWords(itemsName);
    const [saved] = useState<ItemDetailsForm>(() => itemDetailsForm(item));
    const [form, setForm] = useState<ItemDetailsForm>(saved);
    const [imageInput, setImageInput] = useState('');
    const [createPr, setCreatePr] = useState(false);
    const [showsProblems, setShowsProblems] = useState(false);
    const [isSubmitting, startTransition] = useTransition();

    const changeForm = (change: Partial<ItemDetailsForm>) => {
        setForm((previous) => ({ ...previous, ...change }));
    };

    /** The images with the typed address added, or null when what was typed is no address. */
    const imagesWithTyped = (): string[] | null => {
        const typed = imageInput.trim();
        if (typed === '') {
            return form.images;
        }
        if (!isHttpUrl(typed)) {
            toast.error(t('addModal.errors.invalidImageUrl'));
            return null;
        }
        return [...new Set([...form.images, typed])];
    };

    const handleAddImage = () => {
        const images = imagesWithTyped();
        if (images) {
            changeForm({ images });
            setImageInput('');
        }
    };

    const problems = itemDetailsProblems(changedItemDetails(saved, form));
    const messages = {
        required: t('editDetails.required'),
        invalidUrl: t('addModal.errors.invalidUrl'),
        categoriesRequired: t('addModal.categoriesRequired'),
    };
    const problemOf = (field: keyof ItemDetailsForm): string | undefined => {
        const problem = problems[field];
        if (!showsProblems || !problem) {
            return undefined;
        }
        return messages[problem];
    };
    const categoriesProblem = problemOf('categories');

    const save = async (changed: Partial<ItemDetailsForm>) => {
        try {
            const result = await updateItem(workId, {
                item_slug: item.slug!,
                ...changed,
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
                onUpdate?.({ ...itemWithDetails(item, changed), ...fieldsSetByHandIn(result) });
            }
            onClose();
        } catch (error) {
            toast.error(t('updateError'));
        }
    };

    const handleSubmit = () => {
        const images = imagesWithTyped();
        if (!images) {
            return;
        }
        const changed = changedItemDetails(saved, { ...form, images });
        if (Object.keys(problems).length > 0) {
            setShowsProblems(true);
            return;
        }
        if (Object.keys(changed).length === 0) {
            onClose();
            return;
        }
        startTransition(() => save(changed));
    };

    return (
        <Dialog open onOpenChange={onClose}>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>
                        {t('editDetails.title')}: {item.name}
                    </DialogTitle>
                    <WhatToCorrect />
                </DialogHeader>

                <div className="space-y-4 py-2">
                    <FieldSetByHand item={item} field="name">
                        <Input
                            label={`${labels.name} *`}
                            type="text"
                            value={form.name}
                            onChange={(event) => changeForm({ name: event.target.value })}
                            placeholder={labels.namePlaceholder}
                            maxLength={NAME_LENGTH}
                            error={problemOf('name')}
                            variant="form"
                            disabled={isSubmitting}
                        />
                    </FieldSetByHand>

                    <FieldSetByHand item={item} field="description">
                        <Textarea
                            label={`${labels.description} *`}
                            value={form.description}
                            onChange={(event) => changeForm({ description: event.target.value })}
                            placeholder={labels.descriptionPlaceholder}
                            rows={4}
                            maxLength={DESCRIPTION_LENGTH}
                            error={problemOf('description')}
                            variant="form"
                            disabled={isSubmitting}
                        />
                    </FieldSetByHand>

                    <FieldSetByHand item={item} field="category">
                        <CategoriesField
                            existingCategories={categoryChoices ?? saved.categories}
                            selectedCategories={form.categories}
                            onAddCategory={(category) =>
                                changeForm({ categories: [...form.categories, category] })
                            }
                            onRemoveCategory={(category) =>
                                changeForm({
                                    categories: form.categories.filter(
                                        (other) => other !== category,
                                    ),
                                })
                            }
                            isPending={isSubmitting}
                        />
                        {categoriesProblem && (
                            <p className="mt-1.5 text-sm text-danger">{categoriesProblem}</p>
                        )}
                    </FieldSetByHand>

                    <FieldSetByHand item={item} field="collection">
                        <CollectionField
                            value={form.collection}
                            onChange={(collection) => changeForm({ collection })}
                            isPending={isSubmitting}
                        />
                    </FieldSetByHand>

                    <FieldSetByHand item={item} field="source_url">
                        <Input
                            label={t('addModal.sourceUrl')}
                            type="url"
                            value={form.source_url}
                            onChange={(event) => changeForm({ source_url: event.target.value })}
                            placeholder={labels.linkExample}
                            error={problemOf('source_url')}
                            variant="form"
                            disabled={isSubmitting}
                        />
                    </FieldSetByHand>

                    <FieldSetByHand item={item} field="brand">
                        <Input
                            label={t('addModal.brand')}
                            type="text"
                            value={form.brand}
                            onChange={(event) => changeForm({ brand: event.target.value })}
                            placeholder={t('addModal.brandPlaceholder')}
                            maxLength={NAME_LENGTH}
                            variant="form"
                            disabled={isSubmitting}
                        />
                    </FieldSetByHand>

                    <FieldSetByHand item={item} field="brand_logo_url">
                        <Input
                            label={t('addModal.brandLogoUrl')}
                            type="url"
                            value={form.brand_logo_url}
                            onChange={(event) => changeForm({ brand_logo_url: event.target.value })}
                            placeholder={t('addModal.brandLogoUrlPlaceholder')}
                            error={problemOf('brand_logo_url')}
                            variant="form"
                            disabled={isSubmitting}
                        />
                    </FieldSetByHand>

                    <FieldSetByHand item={item} field="images">
                        <ImagesField
                            images={form.images}
                            imageInput={imageInput}
                            setImageInput={setImageInput}
                            onAddImage={handleAddImage}
                            onRemoveImage={(url) =>
                                changeForm({ images: form.images.filter((other) => other !== url) })
                            }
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
}
