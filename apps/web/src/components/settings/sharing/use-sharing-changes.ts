'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import type { SharedViewSettingsDto } from '@ever-works/contracts/api';
import type { SharedViewResult } from '@/app/actions/shared-view';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';

type SettingsRequest = Promise<SharedViewResult<SharedViewSettingsDto>>;

/** Sends one change at a time and shows the settings the API answers with, never a guess. */
export function useSharingChanges(onSettings: (settings: SharedViewSettingsDto) => void) {
    const answerOf = useAnswerOf();
    const [isSaving, setIsSaving] = useState(false);

    async function save(request: SettingsRequest): Promise<boolean> {
        setIsSaving(true);
        const answer = await answerOf(request);
        setIsSaving(false);

        if (answer.success) {
            onSettings(answer.data);
            return true;
        }
        if ('current' in answer && answer.current) onSettings(answer.current);
        toast.error(answer.error);
        return false;
    }

    return { isSaving, save };
}
