'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { usePathname } from '@/i18n/navigation';
import { ROUTES } from '@/lib/constants';
import { withoutWorkspacePrefix } from '@/lib/workspace-scope';

interface BackgroundActivityState {
    /** Show the sidebar indicator? */
    showWorkIndicator: boolean;
    /** Call when a generation starts (or is detected) */
    markGenerating: () => void;
    /** Call when generation finishes */
    clearGenerating: () => void;
}

const BackgroundActivityContext = createContext<BackgroundActivityState | null>(null);

function isWorksPage(path: string): boolean {
    const page = withoutWorkspacePrefix(path);
    if (page === ROUTES.DASHBOARD_WORKS) return true;
    return page?.startsWith(ROUTES.DASHBOARD_WORKS + '/') ?? false;
}

export function BackgroundActivityProvider({ children }: { children: React.ReactNode }) {
    const isOnWorksPage = isWorksPage(usePathname());
    const [isGeneratingWork, setIsGeneratingWork] = useState(false);

    const markGenerating = useCallback(() => {
        setIsGeneratingWork(true);
    }, []);

    const clearGenerating = useCallback(() => {
        setIsGeneratingWork(false);
    }, []);

    const showWorkIndicator = isGeneratingWork && !isOnWorksPage;

    const value = useMemo(
        () => ({
            showWorkIndicator,
            markGenerating,
            clearGenerating,
        }),
        [showWorkIndicator, markGenerating, clearGenerating],
    );

    return (
        <BackgroundActivityContext.Provider value={value}>
            {children}
        </BackgroundActivityContext.Provider>
    );
}

export function useBackgroundActivity() {
    const ctx = useContext(BackgroundActivityContext);
    if (!ctx) {
        throw new Error('useBackgroundActivity must be used within BackgroundActivityProvider');
    }
    return ctx;
}
