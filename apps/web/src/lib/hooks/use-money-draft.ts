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
    /** A larger amount becomes this one while it is typed. */
    maxCents?: number;
    /** What one step of the arrow keys adds. */
    stepCents?: number;
    /** `0` shows 50 dollars as `50`. */
    minimumDecimals?: number;
    /** How the field writes an amount, in place of `minimumDecimals`. */
    textOf?: (cents: number, locale: string) => string;
}

const SIGN_OF_A_STEP = { up: 1, down: -1 } as const;

/** The typed amount of a money field. */
export function useMoneyDraft(
    readPlain: PlainNumberReader,
    {
        currency = 'usd',
        initialCents = null,
        minCents = 1,
        maxCents = Infinity,
        stepCents = 1,
        minimumDecimals = 2,
        textOf = (cents, page) => moneyDraftText(cents, page, minimumDecimals),
    }: MoneyDraftOptions = {},
) {
    const locale = useLocale();
    const { changeValue, ...typedDraft } = useTypedDraft<TypedMoney>(
        {
            read: (draft) => readTypedMoney(draft, locale, readPlain, currency),
            textOf: (cents) => textOf(cents, locale),
            stepFrom: (typed, direction) =>
                steppedCents(typed, SIGN_OF_A_STEP[direction] * stepCents, minCents),
            limit: (cents) => Math.min(maxCents, cents),
        },
        { initial: initialCents, inputMode: 'decimal' },
    );
    return { ...typedDraft, changeCents: changeValue };
}

export type MoneyDraft = ReturnType<typeof useMoneyDraft>;
