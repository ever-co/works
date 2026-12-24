import { NumberChoice } from '@/components/ui/number-choice';
import type { NumberDraft } from '@/lib/hooks/use-number-draft';
import { DraftField } from './draft-field';

/** A number that can have decimals. */
export function DecimalField({ label, draft }: { label: string; draft: NumberDraft }) {
    return (
        <DraftField label={label} field={draft.field} onLeave={draft.settle} onStep={draft.step}>
            <NumberChoice choices={draft.choices} disabled={false} onChoose={draft.choose} />
        </DraftField>
    );
}
