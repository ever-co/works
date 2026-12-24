import { useNumberValue, type FieldNumber } from '@/lib/hooks/use-number-value';
import { DraftField } from './draft-field';

interface NumberFieldProps {
    label: string;
    value: FieldNumber;
    min: number;
    max: number;
    onChange: (value: FieldNumber) => void;
}

/**
 * A whole number of the Work Agent settings. When the person leaves the field, a number outside the
 * limits becomes the nearest one inside.
 */
export function NumberField({ label, value, min, max, onChange }: NumberFieldProps) {
    const draft = useNumberValue({ value, min, max, isWhole: true, staysInside: true, onChange });
    return (
        <DraftField label={label} field={draft.field} onLeave={draft.leave} onStep={draft.step} />
    );
}
