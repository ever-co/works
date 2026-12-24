import type { StepDirection } from '@/components/ui/input';

const SIGN_OF_A_STEP = { up: 1, down: -1 } as const;

/** The text of a whole-number field one step up or down. A text that is no number stays. */
export function steppedDigits(
    text: string,
    direction: StepDirection,
    { min, max }: { min: number; max: number },
): string {
    const next = Number(text.trim()) + SIGN_OF_A_STEP[direction];
    if (Number.isNaN(next)) return text;
    return String(Math.min(max, Math.max(min, next)));
}
