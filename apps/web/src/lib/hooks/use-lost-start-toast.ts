import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

/** Long enough to read two sentences and to choose. */
const SHOWN_MS = 20_000;

/**
 * For the start of something paid that got no answer: it may run all the same, so this offers to
 * look and never to start again.
 */
export function useLostStartToast() {
    const t = useTranslations('common.lostStart');

    return useCallback(
        (text: string, onLook: () => void) => {
            toast.error(text, {
                description: t('mayHaveStarted'),
                action: { label: t('look'), onClick: onLook },
                duration: SHOWN_MS,
            });
        },
        [t],
    );
}
