'use client';

import { useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { updateIdeaResearchAction } from '@/app/actions/settings/idea-research';
import { Switch } from '@/components/ui/switch';
import { useStoredState } from '@/lib/hooks/use-stored-state';
import { readableErrorMessage } from '@/lib/readable-error-message';

const NOTE_CLASS = 'text-xs text-text-secondary dark:text-text-secondary-dark';

interface IdeaResearchSwitchProps {
    /** `null` when the setting could not be read. */
    isOn: boolean | null;
}

/** Lets a person say no to the research about them. It saves as soon as it is switched. */
export function IdeaResearchSwitch({ isOn }: IdeaResearchSwitchProps) {
    const t = useTranslations('dashboard.settings.workAgent.ideaResearch');
    if (isOn === null) {
        return (
            <p role="alert" className={NOTE_CLASS}>
                {t('loadFailed')}
            </p>
        );
    }
    return <LoadedSwitch isOn={isOn} />;
}

function savedToastKey(isOn: boolean) {
    if (isOn) return 'toasts.turnedOn' as const;
    return 'toasts.turnedOff' as const;
}

function LoadedSwitch({ isOn }: { isOn: boolean }) {
    const t = useTranslations('dashboard.settings.workAgent.ideaResearch');
    const [isChecked, setIsChecked] = useStoredState<boolean>(isOn);
    const [isSaving, startSaving] = useTransition();

    const save = (next: boolean) => {
        setIsChecked(next);
        startSaving(async () => {
            try {
                const saved = await updateIdeaResearchAction(next);
                setIsChecked(saved.isOn);
                toast.success(t(savedToastKey(saved.isOn)));
            } catch (error) {
                setIsChecked(!next);
                toast.error(readableErrorMessage(error, t('toasts.error')));
            }
        });
    };

    return (
        <div>
            <Switch
                checked={isChecked}
                onChange={save}
                disabled={isSaving}
                label={t('label')}
                helperText={t('description')}
                className="mt-0 items-start"
                data-testid="idea-research-switch"
            />
            {!isChecked && (
                <p role="status" className={`${NOTE_CLASS} mt-3`}>
                    {t('off')}
                </p>
            )}
        </div>
    );
}
