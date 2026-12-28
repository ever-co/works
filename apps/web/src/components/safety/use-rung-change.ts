'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { LadderedActionCategory, ResolvedLadder } from '@ever-works/contracts';
import type { SafetyActionResult } from '@/app/actions/settings/safety';
import { useRouter } from '@/i18n/navigation';
import { readableErrorMessage } from '@/lib/readable-error-message';
import { isNotEnforcedYet } from './ladder.shared';
import { useSafetyNames } from './use-safety-names';

/**
 * The ladder on screen and the one change going on. The API answers every change with the ladder
 * as it is now, so that is what the screen shows; after a refusal the page is read again.
 */
export function useRungChange(loaded: ResolvedLadder) {
    const t = useTranslations('dashboard.settings.safety');
    const names = useSafetyNames();
    const router = useRouter();
    const [source, setSource] = useState(loaded);
    const [ladder, setLadder] = useState(loaded);
    const [busyCategory, setBusyCategory] = useState<LadderedActionCategory | null>(null);

    if (source !== loaded) {
        setSource(loaded);
        setLadder(loaded);
    }

    const announce = (category: LadderedActionCategory, next: ResolvedLadder) => {
        const entry = next.entries.find((row) => row.category === category);
        if (!entry) return;
        const words = { category: names.category(category), rung: names.rung(entry.rung) };
        if (isNotEnforcedYet(entry)) {
            // "Now on Ask" would promise a question that nobody asks yet.
            toast.success(t('ladder.cellLabel', { ...words, state: t('ladder.states.starting') }));
            return;
        }
        toast.success(t('toast.saved', words));
    };

    /** Answers whether the change went through. */
    const change = async (
        category: LadderedActionCategory,
        ask: () => Promise<SafetyActionResult<ResolvedLadder>>,
    ): Promise<boolean> => {
        setBusyCategory(category);
        try {
            const result = await ask();
            if (!result.success) {
                toast.error(result.error);
                router.refresh();
                return false;
            }
            setLadder(result.data);
            announce(category, result.data);
            return true;
        } catch (error) {
            toast.error(readableErrorMessage(error, t('toast.failed')));
            return false;
        } finally {
            setBusyCategory(null);
        }
    };

    return { ladder, busyCategory, change };
}
