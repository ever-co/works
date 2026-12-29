'use client';

import type { ReactNode } from 'react';
import { useSelectedLayoutSegment } from 'next/navigation';

/** Leaves out the page behind a tab: it would end in "not found" for everybody but the owner. */
export function AgentOverviewOnly({ children }: { children: ReactNode }) {
    const openTab = useSelectedLayoutSegment();
    if (openTab !== null) return null;
    return <>{children}</>;
}
