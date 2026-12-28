'use client';

import { useTranslations } from 'next-intl';
import type { TrustRung } from '@ever-works/contracts';
import { Button } from '@/components/ui/button';
import type { RungChoice } from './ladder.shared';
import { LadderNote } from './LadderNote';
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
        <LadderNote sentence={sentence()} testId={`ladder-note-${choice.kind}`}>
            {choice.kind === 'skip' && (
                <Button size="sm" variant="secondary" onClick={() => onMoveTo(choice.first)}>
                    {t('promote.confirm', { rung: names.rung(choice.first) })}
                </Button>
            )}
        </LadderNote>
    );
}
