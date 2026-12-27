import { AmountChoice } from '@/components/ui/amount-choice';
import type { MoneyDraft } from '@/lib/hooks/use-money-draft';
import { DraftField } from './draft-field';

/** An amount in US dollars. A whole amount shows no cents. */
export function MoneyField({ label, draft }: { label: string; draft: MoneyDraft }) {
    return (
        <DraftField label={label} field={draft.field} onLeave={draft.settle} onStep={draft.step}>
            <AmountChoice
                choices={draft.choices}
                currency="usd"
                disabled={false}
                onChoose={draft.choose}
            />
        </DraftField>
    );
}
