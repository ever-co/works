'use client';

import { useLayoutEffect, type ComponentProps } from 'react';
import { applyStoredTheme } from '@/lib/hooks/use-theme';
import DashboardError from './(dashboard)/error';

/** For the pages outside the dashboard, and for the dashboard when its own frame cannot load. */
export default function PageError(props: ComponentProps<typeof DashboardError>) {
    // Before the first paint, so that a dark page does not flash white.
    useLayoutEffect(applyStoredTheme, []);

    return (
        <div className="flex min-h-screen">
            <DashboardError {...props} />
        </div>
    );
}
