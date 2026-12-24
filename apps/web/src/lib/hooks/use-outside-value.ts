import { useState } from 'react';

/**
 * Tells a field with its own text when the value from outside is another one than before. The
 * answer names a value the field handed over itself, so it does not come back as news.
 */
export function useOutsideValue<Value>(value: Value, onNews: (value: Value) => void) {
    const [known, setKnown] = useState<Value>(value);
    if (!Object.is(value, known)) {
        setKnown(() => value);
        onNews(value);
    }
    return (own: Value) => setKnown(() => own);
}
