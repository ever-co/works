import { useState } from 'react';
import type { FieldNumber } from './use-number-value';
import { useOutsideValue } from './use-outside-value';

/**
 * The state of a control. It follows the stored value when that one changes, and keeps what the
 * person set when the page is only refreshed.
 */
export function useStoredState<Value extends string | boolean | FieldNumber>(stored: Value) {
    const [value, setValue] = useState(stored);
    useOutsideValue(stored, setValue);
    return [value, setValue] as const;
}
