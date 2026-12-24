import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { FieldNumber } from '@/lib/hooks/use-number-value';
import { UnreadableNumber } from '@/lib/utils/unreadable-number';

interface NumberToSave {
    label: string;
    value: FieldNumber;
    /** An empty field means nothing here. */
    isNeeded?: boolean;
    /** The field is not on the page, so nobody can correct it. */
    isHidden?: boolean;
}

type SavedNumber<Field> = Field extends { isNeeded: true } ? number : number | null;

type SavedNumbers<Fields> = { [Key in keyof Fields]: SavedNumber<Fields[Key]> };

function asksForCorrection({ value, isNeeded, isHidden }: NumberToSave): boolean {
    if (isHidden) return false;
    const isMissing = isNeeded === true && value === null;
    return isMissing || value instanceof UnreadableNumber;
}

function savedNumber({ value }: NumberToSave): number | null {
    if (typeof value === 'number') return value;
    return null;
}

/**
 * Hands over the numbers of a form for saving. When a text in them is not one number, it names the
 * fields in a message and hands over nothing.
 */
export function useNumbersToSave() {
    const t = useTranslations('dashboard.plugins');
    return <const Fields extends Record<string, NumberToSave>>(
        fields: Fields,
    ): SavedNumbers<Fields> | null => {
        const refused = Object.values(fields).filter(asksForCorrection);
        if (refused.length > 0) {
            const labels = refused.map((field) => field.label).join(', ');
            toast.error(t('invalidNumbers', { fields: labels }));
            return null;
        }
        const saved = Object.entries(fields).map(([key, field]) => [key, savedNumber(field)]);
        return Object.fromEntries(saved) as SavedNumbers<Fields>;
    };
}
