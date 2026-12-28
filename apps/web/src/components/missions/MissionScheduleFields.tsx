'use client';

import { useTranslations } from 'next-intl';
import { AccountRequiredNote } from '@/components/anonymous/AccountRequiredNote';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { Mission, MissionType } from '@/lib/api/missions';

export interface MissionScheduleFieldsProps {
    /** The Mission as it is saved now. */
    mission: Mission;
    /** The choice in the form, not saved yet. */
    type: MissionType;
    onTypeChange: (type: MissionType) => void;
    schedule: string;
    onScheduleChange: (schedule: string) => void;
    canEdit: boolean;
    /** The person tried to save a scheduled Mission without a schedule. */
    isScheduleMissing: boolean;
}

const LABEL_CLASS = 'block text-xs text-text-muted dark:text-text-muted-dark';
const NOTE_CLASS = 'text-xs text-text-secondary dark:text-text-secondary-dark';

type SwitchNote = 'removesSchedule' | 'notActive' | 'completed';

/** What saving the new choice means for this Mission, or `null` when the choice did not change. */
function switchNote(mission: Mission, type: MissionType): SwitchNote | null {
    if (type === mission.type) return null;
    if (type === 'one-shot') return 'removesSchedule';
    if (mission.status === 'active') return null;
    if (mission.status === 'completed') return 'completed';
    return 'notActive';
}

/** One time or on a schedule, for the settings card of a Mission. */
export function MissionScheduleFields({
    mission,
    type,
    onTypeChange,
    schedule,
    onScheduleChange,
    canEdit,
    isScheduleMissing,
}: MissionScheduleFieldsProps) {
    const t = useTranslations('dashboard.missionDetail');
    const tForm = useTranslations('dashboard.missionsPage.newPage');
    const isScheduled = type === 'scheduled';
    const note = switchNote(mission, type);
    const describedBy = isScheduleMissing
        ? 'mission-schedule-hint mission-schedule-error'
        : 'mission-schedule-hint';

    return (
        <>
            {canEdit && (
                <div className="space-y-1.5">
                    <label htmlFor="mission-type" className={LABEL_CLASS}>
                        {tForm('typeLabel')}
                    </label>
                    <Select
                        id="mission-type"
                        size="sm"
                        value={type}
                        onValueChange={(value) => onTypeChange(value as MissionType)}
                        data-testid="mission-type-select"
                    >
                        <option value="one-shot">{tForm('typeOneShot')}</option>
                        <option value="scheduled">{tForm('typeScheduled')}</option>
                    </Select>
                </div>
            )}
            {isScheduled && (
                <div className="space-y-1.5">
                    <AccountRequiredNote action="schedule" />
                    <label htmlFor="mission-schedule" className={LABEL_CLASS}>
                        {t('fields.schedule')}
                    </label>
                    <Textarea
                        id="mission-schedule"
                        dir="ltr"
                        value={schedule}
                        onChange={(event) => onScheduleChange(event.target.value)}
                        rows={1}
                        placeholder="0 9 * * MON"
                        className="font-mono text-xs"
                        aria-describedby={describedBy}
                        aria-invalid={isScheduleMissing}
                    />
                    <p id="mission-schedule-hint" className={LABEL_CLASS}>
                        {tForm('scheduleHint')}
                    </p>
                    {isScheduleMissing && (
                        <p id="mission-schedule-error" role="alert" className="text-xs text-danger">
                            {tForm('scheduleRequired')}
                        </p>
                    )}
                </div>
            )}
            {note && (
                <p role="status" data-testid="mission-type-note" className={NOTE_CLASS}>
                    {t(`scheduleSwitch.${note}`)}
                </p>
            )}
        </>
    );
}
