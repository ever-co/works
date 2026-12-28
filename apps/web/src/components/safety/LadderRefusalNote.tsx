'use client';

import { AlertTriangle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { TrustRung } from '@ever-works/contracts';
import { Button } from '@/components/ui/button';
import type { RungChoice } from './ladder.shared';
import { useSafetyNames } from './use-safety-names';

/** The choices the ladder answers with a sentence instead of a change. */
export type RefusedRungChoice = Extract<RungChoice, { kind: 'skip' | 'ceiling' | 'money' }>;

/** Why the rung just chosen was not set, right under its row, with the step that does work. */
export function LadderRefusalNote({
    choice,
    onMoveTo,
}: {
    choice: RefusedRungChoice;
    onMoveTo: (rung: TrustRung) => void;
}) {
    const t = useTranslations('dashboard.settings.safety');
    const names = useSafetyNames();

    const sentence = (): string => {
        if (choice.kind === 'money') return t('refuse.money');
        if (choice.kind === 'ceiling') return t('refuse.ceiling');
        return t('refuse.skip', {
            rung: names.rung(choice.first),
            next: names.rung(choice.wanted),
        });
    };

    return (
        <div
            role="alert"
            data-testid={`ladder-note-${choice.kind}`}
            className="flex flex-wrap items-center gap-3 rounded-md border border-warning/20 bg-warning/10 px-3 py-2 text-sm text-text dark:text-text-dark"
        >
            <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden />
            <p className="min-w-0 flex-1 basis-56">{sentence()}</p>
            {choice.kind === 'skip' && (
                <Button size="sm" variant="secondary" onClick={() => onMoveTo(choice.first)}>
                    {t('promote.confirm', { rung: names.rung(choice.first) })}
                </Button>
            )}
        </div>
    );
}
