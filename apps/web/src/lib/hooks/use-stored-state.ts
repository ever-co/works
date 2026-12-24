import { useState } from 'react';
import { useOutsideValue } from './use-outside-value';

/**
 * The state of a control. It follows the stored value when that one changes, and keeps what the
 * person set when the page is only refreshed.
 */
export function useStoredState<Value extends string | number | boolean | null>(stored: Value) {
    const [value, setValue] = useState(stored);
    useOutsideValue(stored, setValue);
    return [value, setValue] as const;
}
