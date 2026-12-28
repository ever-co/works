'use client';

import { useLayoutEffect } from 'react';
import { applyStoredTheme } from '@/lib/hooks/use-theme';

/**
 * Sets the theme once more when React draws the page itself, as for "Page not
 * found": the browser never runs an inline script that React adds.
 */
export function StoredTheme() {
    useLayoutEffect(applyStoredTheme, []);
    return null;
}
