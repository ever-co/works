'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { updateItem } from '@/app/actions/dashboard/items';
import type { ItemData } from '@/lib/api/types-only';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { fieldsSetByHandIn } from './FieldSetByHand';
import { useItemsContext } from './ItemsContext';

type OnUpdate = (item: Partial<ItemData>) => void;

/** The images of an item with a picture in front, which is not added a second time. */
function withPicture(images: readonly string[] = [], picture: string): string[] {
    if (images.includes(picture)) {
        return [...images];
    }
    return [picture, ...images];
}

/** Puts a picture that was taken for an item on it. When that fails, it stays on screen to try again. */
export function useSavePicture(item: ItemData, onUpdate?: OnUpdate) {
    const t = useTranslations('dashboard.workDetail.items');
    const { workId } = useItemsContext();
    const [isSavingPicture, setIsSavingPicture] = useState(false);
    // "Save again" is clicked later, and the item may have changed by then.
    const latestItem = useRef(item);
    const notSavedYet = useRef<string | null>(null);

    useEffect(() => {
        latestItem.current = item;
    }, [item]);

    function sayNotSaved(picture: string, reason: string) {
        toast.error(t('screenshot.notSaved'), {
            description: reason,
            duration: Infinity,
            closeButton: true,
            action: {
                label: t('screenshot.saveAgain'),
                onClick: () => sendPicture(picture, t('screenshot.success')),
            },
        });
    }

    async function sendPicture(picture: string, successMessage: string) {
        const { slug, images: imagesBefore } = latestItem.current;
        const images = withPicture(imagesBefore, picture);
        setIsSavingPicture(true);
        try {
            const result = await updateItem(workId, { item_slug: slug!, images });
            if (result.status !== 'success') {
                throw new Error(result.message);
            }
            notSavedYet.current = null;
            onUpdate?.({ images, ...fieldsSetByHandIn(result) });
            toast.success(successMessage);
        } catch (error) {
            const reason = readableErrorMessage(error, t('updateError'));
            notSavedYet.current = picture;
            onUpdate?.({ images });
            sayNotSaved(picture, reason);
        } finally {
            setIsSavingPicture(false);
        }
    }

    async function savePicture(picture: string, successMessage: string) {
        const isThere = latestItem.current.images?.includes(picture) ?? false;
        const isSaved = isThere && notSavedYet.current !== picture;
        if (isSaved) {
            toast.success(successMessage);
            return;
        }
        await sendPicture(picture, successMessage);
    }

    return { isSavingPicture, savePicture };
}
