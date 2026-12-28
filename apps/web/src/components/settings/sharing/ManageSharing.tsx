'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { SharedViewSettingsDto } from '@ever-works/contracts/api';
import { updateSharedView } from '@/app/actions/shared-view';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/lib/constants';
import { answerQuestion, type SharingQuestion } from './sharing-questions';
import { PublishedSections, SearchEngines } from './SharingChoices';
import { SharingLink } from './SharingLink';
import { SharingOff } from './SharingOff';
import { SharingPreview } from './SharingPreview';
import { SharingQuestionDialog } from './SharingQuestionDialog';
import { useSharingChanges } from './use-sharing-changes';

function shareUrl(publicOrigin: string, settings: SharedViewSettingsDto): string | null {
    if (!settings.link) return null;
    return new URL(ROUTES.shareView(settings.link.token), publicOrigin).toString();
}

interface ManageSharingProps {
    organizationId: string;
    settings: SharedViewSettingsDto;
    /** Where this deployment is served, for the link that is copied. */
    publicOrigin: string;
    onSettings: (settings: SharedViewSettingsDto) => void;
}

/** Everything the owner of the workspace can change about its published view. */
export function ManageSharing({
    organizationId,
    settings,
    publicOrigin,
    onSettings,
}: ManageSharingProps) {
    const t = useTranslations('dashboard.sharing');
    const { isSaving, save } = useSharingChanges(onSettings);
    const [question, setQuestion] = useState<SharingQuestion | null>(null);
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);

    const isOn = settings.status === 'active';
    const isDialogOpen = question !== null || isPreviewOpen;

    async function confirm(confirmed: SharingQuestion) {
        const isSaved = await save(answerQuestion(confirmed, organizationId, settings));
        setQuestion(null);
        const hasNewLink = isSaved && confirmed === 'regenerate';
        if (hasNewLink) toast.success(t('link.replaced'));
    }

    function cancel() {
        if (!isSaving) setQuestion(null);
    }

    function publishBoard(isPublished: boolean) {
        void save(updateSharedView(organizationId, { sections: { board: isPublished } }));
    }

    function askAboutSearch(isAllowed: boolean) {
        if (isAllowed) setQuestion('allowSearch');
        else setQuestion('blockSearch');
    }

    const previewButton = (
        <Button variant="secondary" onClick={() => setIsPreviewOpen(true)}>
            {t('preview')}
        </Button>
    );

    return (
        <>
            {isOn ? (
                <div className="space-y-8">
                    <div className="space-y-4">
                        <SharingLink
                            url={shareUrl(publicOrigin, settings)}
                            settings={settings}
                            isCopyKeyOn={!isDialogOpen}
                        />
                        <div className="flex flex-wrap gap-3">
                            {previewButton}
                            <Button variant="secondary" onClick={() => setQuestion('regenerate')}>
                                {t('regenerate')}
                            </Button>
                            <Button variant="secondary" onClick={() => setQuestion('turnOff')}>
                                {t('turnOff')}
                            </Button>
                        </div>
                    </div>
                    <PublishedSections
                        settings={settings}
                        isSaving={isSaving}
                        onBoard={publishBoard}
                    />
                    <SearchEngines
                        isAllowed={settings.searchIndexable}
                        isSaving={isSaving}
                        onChoose={askAboutSearch}
                    />
                </div>
            ) : (
                <SharingOff
                    hasOlderLink={settings.exists}
                    actions={
                        <>
                            {previewButton}
                            <Button onClick={() => setQuestion('turnOn')}>{t('turnOn')}</Button>
                        </>
                    }
                />
            )}
            {question && (
                <SharingQuestionDialog
                    question={question}
                    hasOlderLink={settings.exists}
                    isSaving={isSaving}
                    onConfirm={() => void confirm(question)}
                    onCancel={cancel}
                />
            )}
            {isPreviewOpen && (
                <SharingPreview
                    organizationId={organizationId}
                    isOn={isOn}
                    onClose={() => setIsPreviewOpen(false)}
                />
            )}
        </>
    );
}
