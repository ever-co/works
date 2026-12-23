import { useLocale } from 'next-intl';
import {
    moneyDraftText,
    readTypedMoney,
    steppedCents,
    type TypedMoney,
} from '@/lib/utils/typed-money';
import type { PlainNumberReader } from '@/lib/utils/typed-number';
import { useTypedDraft } from './use-typed-draft';

interface MoneyDraftOptions {
    /** The currency of the amount, whose sign the field takes too. */
    currency?: string;
    /** The stored amount the field starts with. */
    initialCents?: number | null;
    /** The smallest amount the arrow keys reach. */
    minCents?: number;
    /** `0` shows 50 dollars as `50`. */
    minimumDecimals?: number;
}

const CENTS_OF_A_STEP = { up: 1, down: -1 } as const;

/** The typed amount of a money field. One step is one cent. */
export function useMoneyDraft(
    readPlain: PlainNumberReader,
    {
        currency = 'usd',
        initialCents = null,
        minCents = 1,
        minimumDecimals = 2,
    }: MoneyDraftOptions = {},
) {
    const locale = useLocale();
    const { changeValue, ...typedDraft } = useTypedDraft<TypedMoney>(
        {
            read: (draft) => readTypedMoney(draft, locale, readPlain, currency),
            textOf: (cents) => moneyDraftText(cents, locale, minimumDecimals),
            stepFrom: (typed, direction) =>
                steppedCents(typed, CENTS_OF_A_STEP[direction], minCents),
        },
        { initial: initialCents, inputMode: 'decimal' },
    );
    return { ...typedDraft, changeCents: changeValue };
}
