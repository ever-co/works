'use client';

import type { ComponentProps } from 'react';
import DashboardError from './(dashboard)/error';

/** For the pages outside the dashboard, and for the dashboard when its own frame cannot load. */
export default function PageError(props: ComponentProps<typeof DashboardError>) {
    return (
        <div className="flex min-h-screen">
            <DashboardError {...props} />
        </div>
    );
}
