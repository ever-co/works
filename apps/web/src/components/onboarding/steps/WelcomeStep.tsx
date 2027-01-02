'use client';

import { useTranslations } from 'next-intl';
import { Boxes, GitBranch, Rocket } from 'lucide-react';
import type { ConnectSuggestion } from '@/lib/ever-platform/licence-suggestions';
import { ConnectEverPlatformCard } from '../ConnectEverPlatformCard';

export interface WelcomeStepProps {
    /**
     * Labels of the remaining wizard steps (Welcome excluded), passed from the
     * parent so the "what's next" overview always mirrors the dynamic flow
     * (6 base steps, up to 9 with BYOK config steps). Derived from
     * `computeStepList` with the same names the SideNav uses, so the
     * numbering here matches the sidebar.
     */
    readonly upcomingSteps?: ReadonlyArray<string>;
    /**
     * A self-hosted installation, for a person who can connect it: the one
     * optional "Connect to Ever Platform" card. `null` for everyone else.
     */
    readonly connectSuggestion?: ConnectSuggestion | null;
    /** "Not now" on that card: the setup goes on to the next step at once. */
    readonly onConnectNotNow?: () => void;
}

/**
 * Welcome step — introduces Ever Works and previews the next steps on one
 * screen. No choices here; just a "Next" call to action. The optional
 * "Connect to Ever Platform" card sits above the list of steps, so it is seen
 * without scrolling; it asks for nothing and "Next" works the same with it.
 */
export function WelcomeStep({
    upcomingSteps = [],
    connectSuggestion = null,
    onConnectNotNow,
}: WelcomeStepProps) {
    const t = useTranslations('onboarding.setup.welcome');
    const features = [
        { Icon: Boxes, title: t('buildTitle'), description: t('buildDescription') },
        { Icon: GitBranch, title: t('generatedTitle'), description: t('generatedDescription') },
        { Icon: Rocket, title: t('deployTitle'), description: t('deployDescription') },
    ];

    return (
        <div className="space-y-6 max-w-2xl">
            <div className="flex items-start gap-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-secondary dark:bg-white/5">
                    <Boxes className="w-5 h-5 text-text-secondary dark:text-text-secondary-dark" />
                </div>
                <div>
                    <h3 className="text-lg font-semibold text-text dark:text-text-dark">
                        {t('title')}
                    </h3>
                    <p className="mt-1 text-sm text-text-muted dark:text-text-muted-dark">
                        {t('description')}
                    </p>
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {features.map((feature) => (
                    <div
                        key={feature.title}
                        className="rounded-lg border border-border dark:border-border-dark bg-surface dark:bg-surface-dark p-4"
                    >
                        <feature.Icon className="w-4 h-4 text-text-secondary dark:text-text-secondary-dark mb-2.5" />
                        <p className="text-xs font-semibold text-text dark:text-text-dark mb-1">
                            {feature.title}
                        </p>
                        <p className="text-xs text-text-muted dark:text-text-muted-dark leading-relaxed">
                            {feature.description}
                        </p>
                    </div>
                ))}
            </div>

            <ConnectEverPlatformCard
                suggestion={connectSuggestion}
                onNotNow={() => onConnectNotNow?.()}
            />

            {upcomingSteps.length > 0 ? (
                <div className="rounded-xl border border-border dark:border-border-dark bg-surface-secondary/40 dark:bg-surface-secondary-dark/30 p-5">
                    <p className="text-sm font-semibold text-text dark:text-text-dark">
                        {t('next')}
                    </p>
                    <ol className="mt-3 space-y-2">
                        {upcomingSteps.map((label, index) => (
                            <li
                                key={`${index}-${label}`}
                                className="flex items-center gap-3 text-sm text-text-secondary dark:text-text-secondary-dark"
                            >
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border dark:border-border-dark text-[11px] font-semibold text-text-muted dark:text-text-muted-dark">
                                    {index + 1}
                                </span>
                                {label}
                            </li>
                        ))}
                    </ol>
                </div>
            ) : null}
        </div>
    );
}
