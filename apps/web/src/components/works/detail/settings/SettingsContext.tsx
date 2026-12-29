'use client';

import { useRouter } from '@/i18n/navigation';
import { updateWork } from '@/app/actions/dashboard';
import { Work, UpdateWorkDto } from '@/lib/api';
import { AuthUser } from '@/lib/auth';
import { useTranslations } from 'next-intl';
import {
    createContext,
    PropsWithChildren,
    useCallback,
    useContext,
    useMemo,
    useState,
    useTransition,
} from 'react';
import { toast } from 'sonner';
import { mayChooseRepositoryOwner } from '@/lib/works/work-settings-update.shared';
import { useAnswerOf } from '@/lib/hooks/use-answer-of';

type SettingsContextType = {
    work: Work;
    user: AuthUser;
    formData: UpdateWorkDto;
    setFormData: React.Dispatch<React.SetStateAction<UpdateWorkDto>>;
};

export const SettingsContext = createContext<SettingsContextType>({} as SettingsContextType);

/** The form with the Work's new owner, unless the person has chosen another one in the form. */
function withMovedOwner(form: UpdateWorkDto, previous: string, current: string): UpdateWorkDto {
    if (form.owner !== previous) {
        return form;
    }
    return { ...form, owner: current };
}

export const SettingsProvider = ({
    user,
    work,
    children,
}: PropsWithChildren<{
    work: Work;
    user: AuthUser;
}>) => {
    const [formData, setFormData] = useState<UpdateWorkDto>({
        name: work.name,
        description: work.description,
        organization: work.organization,
        owner: work.owner || '',
        readmeConfig: work.readmeConfig || {
            header: '',
            overwriteDefaultHeader: false,
            footer: '',
            overwriteDefaultFooter: false,
        },
        committerName: work.committerName ?? null,
        committerEmail: work.committerEmail ?? null,
    });

    // A Work that follows its moved repository can get a new owner while the form is open.
    // A form that kept the old one would show it, and send it with the next save.
    const storedOwner = work.owner || '';
    const [knownOwner, setKnownOwner] = useState(storedOwner);
    if (storedOwner !== knownOwner) {
        setKnownOwner(storedOwner);
        setFormData((form) => withMovedOwner(form, knownOwner, storedOwner));
    }

    const value = useMemo(() => {
        return {
            user,
            work,
            formData,
            setFormData,
        };
    }, [formData, setFormData, work, user]);

    return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
};

export const useSettings = () => {
    const context = useContext(SettingsContext);
    if (!context) {
        throw new Error('useSettings must be used within a SettingsProvider');
    }

    const router = useRouter();
    const t = useTranslations('dashboard.workDetail.settings');
    const answerOf = useAnswerOf();
    const [isPending, startTransition] = useTransition();

    const { work, formData } = context;

    // The owner fields stay editable while the Work may still have no
    // repositories (never generated, or a first generation that failed or was
    // cancelled) — the rule the API applies; it refuses once one exists.
    const canEditOrganization = mayChooseRepositoryOwner(work);

    const handleUpdate = useCallback(
        (e: React.FormEvent) => {
            e.preventDefault();

            startTransition(async () => {
                const result = await answerOf(updateWork(work.id, formData), { canRepeat: true });

                if (result.success) {
                    toast.success(result.message || t('updateSuccess'));
                    router.refresh();
                } else {
                    toast.error(result.error || t('updateFailed'));
                }
            });
        },
        [answerOf, formData, work, router, t],
    );

    return {
        context,
        canEditOrganization,
        isPending,
        handleUpdate,
    };
};
