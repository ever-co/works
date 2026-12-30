'use client';

import { useTranslations } from 'next-intl';
import { Checkbox } from '@/components/ui/checkbox';

interface Props {
    checked: boolean;
    disabled: boolean;
    /** The text of the Skill does not fit into a content run, so ticking the box has no effect yet. */
    isTooLong: boolean;
    onChange: (checked: boolean) => void;
}

/** Whether the runs that write the content of a Work follow the Skill. */
export function ContentUseBox({ checked, disabled, isTooLong, onChange }: Props) {
    const t = useTranslations('dashboard.skillsPage.detail');
    const tooLongNote = isTooLong ? t('contentUseTooLong') : undefined;

    return (
        <Checkbox
            checked={checked}
            disabled={disabled}
            onChange={(event) => onChange(event.target.checked)}
            label={t('contentUse')}
            description={tooLongNote}
        />
    );
}
