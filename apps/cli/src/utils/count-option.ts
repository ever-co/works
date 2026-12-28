import { CommandRefusal } from './script-command';

/** A whole number typed after an option, like `--limit 20`. */
export function readCount(value: string, option: string, max?: number): number {
    const count = Number(value);
    const isWholeNumber = Number.isInteger(count) && count >= 1;
    if (!isWholeNumber) {
        throw new CommandRefusal('invalid', `${option} must be a whole number above 0.`, {
            option,
        });
    }
    if (max !== undefined && count > max) {
        throw new CommandRefusal('invalid', `${option} can be ${max} at most.`, { option });
    }
    return count;
}

/** How many rows `--offset` skips. */
export function readOffset(value: string | undefined): number | undefined {
    if (value === undefined || value === '0') {
        return undefined;
    }
    return readCount(value, '--offset');
}
