import type { SharedViewSettingsDto } from '@ever-works/contracts/api';
import {
    createSharedView,
    regenerateSharedViewLink,
    updateSharedView,
    type SharedViewResult,
} from '@/app/actions/shared-view';

/** The changes that open the board to more people, or take something away from them. */
export type SharingQuestion = 'turnOn' | 'turnOff' | 'regenerate' | 'allowSearch' | 'blockSearch';

interface QuestionLook {
    actionKey:
        | 'turnOn'
        | 'turnOff'
        | 'regenerate'
        | 'questions.allowSearch.action'
        | 'questions.blockSearch.action';
    variant: 'primary' | 'danger';
}

export const QUESTION_LOOKS: Record<SharingQuestion, QuestionLook> = {
    turnOn: { actionKey: 'turnOn', variant: 'primary' },
    turnOff: { actionKey: 'turnOff', variant: 'danger' },
    regenerate: { actionKey: 'regenerate', variant: 'danger' },
    allowSearch: { actionKey: 'questions.allowSearch.action', variant: 'primary' },
    blockSearch: { actionKey: 'questions.blockSearch.action', variant: 'primary' },
};

export function answerQuestion(
    question: SharingQuestion,
    organizationId: string,
    settings: SharedViewSettingsDto,
): Promise<SharedViewResult<SharedViewSettingsDto>> {
    switch (question) {
        case 'turnOn':
            return createSharedView(organizationId);
        case 'turnOff':
            return updateSharedView(organizationId, { status: 'paused' });
        case 'regenerate':
            return regenerateSharedViewLink(organizationId, settings.rotationCount);
        case 'allowSearch':
            return updateSharedView(organizationId, { searchIndexable: true });
        case 'blockSearch':
            return updateSharedView(organizationId, { searchIndexable: false });
    }
}
