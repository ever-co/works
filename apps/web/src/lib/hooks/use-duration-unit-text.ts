import { useMemo } from 'react';
import { useFormatter } from 'next-intl';

type DurationUnit = 'millisecond' | 'second' | 'minute' | 'hour';

interface DurationDigits {
    /** `2` writes `04m`, which keeps the durations of a list in line. */
    integer?: number;
    fraction?: number;
}

export type DurationUnitText = (
    value: number,
    unit: DurationUnit,
    digits?: DurationDigits,
) => string;

/** One part of a duration in the language of the formatter: `5m` in English, `5 Min.` in German. */
export function durationUnitText(
    format: Pick<ReturnType<typeof useFormatter>, 'number'>,
): DurationUnitText {
    return (value, unit, digits = {}) =>
        format.number(value, {
            style: 'unit',
            unit,
            unitDisplay: 'narrow',
            minimumIntegerDigits: digits.integer ?? 1,
            minimumFractionDigits: digits.fraction ?? 0,
            maximumFractionDigits: digits.fraction ?? 0,
        });
}

export function useDurationUnitText(): DurationUnitText {
    const format = useFormatter();

    return useMemo(() => durationUnitText(format), [format]);
}
