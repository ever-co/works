'use client';

import { useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { AlertCircle, ArrowLeft, ArrowRight, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SHORT_DATE, useDateTimeText } from '@/components/ui/show-datetime';
import { Link, useRouter } from '@/i18n/navigation';
import { packBonusPercent } from '@/lib/api/billing.shared';
import { creditsForProviderCents, type CreditsPricing } from '@/lib/api/credits.shared';
import { ROUTES } from '@/lib/constants';
import { formatMoneyCents, WITHOUT_EMPTY_CENTS } from '@/lib/utils/money';
import { CreditPriceTable } from './CreditPriceTable';
import { PaygTierList } from './PaygTierList';

/** The list takes effect on a calendar day, which is the same day for everybody. */
const EFFECTIVE_DATE: Intl.DateTimeFormatOptions = { ...SHORT_DATE, timeZone: 'UTC' };

const ONE_DOLLAR_CENTS = 100;

const CARD = 'rounded-lg border border-border dark:border-border-dark p-5 space-y-3';
const CARD_TITLE = 'text-sm font-semibold text-text dark:text-text-dark';
const NOTE = 'text-xs text-text-muted dark:text-text-muted-dark';

function usePriceListTexts() {
    return useTranslations('dashboard.settings.creditPriceList');
}

function useDollars() {
    const locale = useLocale();
    return (cents: number) => formatMoneyCents(cents, 'usd', locale, WITHOUT_EMPTY_CENTS);
}

/** Which list this is. An API that is older than the list names no version, so nothing is shown. */
function VersionLine({ pricing }: { pricing: CreditsPricing }) {
    const t = usePriceListTexts();
    const dateTimeText = useDateTimeText();
    const version = pricing.priceList?.version ?? pricing.pricebookVersion;
    const effectiveFrom = pricing.priceList?.effectiveFrom || pricing.pricebookEffectiveFrom;

    if (version === undefined) {
        return null;
    }
    const date = effectiveFrom ? dateTimeText(effectiveFrom, EFFECTIVE_DATE) : '';
    return (
        <p className={NOTE} data-testid="price-list-version">
            {date ? t('version', { version, date }) : t('versionOnly', { version })}
        </p>
    );
}

function WorthCard({ pricing }: { pricing: CreditsPricing }) {
    const t = usePriceListTexts();
    const dollars = useDollars();
    const hasDailyCredits = pricing.dailyFreeCredits > 0;
    const conversion = {
        amount: dollars(ONE_DOLLAR_CENTS),
        credits: t('credits', { count: creditsForProviderCents(ONE_DOLLAR_CENTS, pricing) }),
    };

    return (
        <section className={CARD} data-testid="price-list-worth">
            <h3 className={CARD_TITLE}>{t('rateTitle')}</h3>
            <p className="text-xl font-semibold text-text dark:text-text-dark">
                {t('credits', { count: pricing.creditsPerDollar })} = {dollars(ONE_DOLLAR_CENTS)}
            </p>
            <p className={NOTE}>
                {pricing.marginPercent > 0
                    ? t('conversionWithMargin', { ...conversion, margin: pricing.marginPercent })
                    : t('conversion', conversion)}
            </p>
            {hasDailyCredits ? (
                <div data-testid="price-list-daily">
                    <p className="text-sm text-text dark:text-text-dark">
                        {t('daily', { credits: t('credits', { count: pricing.dailyFreeCredits }) })}
                    </p>
                    <p className={NOTE}>{t('dailyHint')}</p>
                </div>
            ) : null}
        </section>
    );
}

function PacksCard({ packs }: { packs: CreditsPricing['packs'] }) {
    const t = usePriceListTexts();
    const tBilling = useTranslations('dashboard.settings.billing.credits');
    const locale = useLocale();

    return (
        <section className={CARD} data-testid="price-list-packs">
            <h3 className={CARD_TITLE}>{t('packsTitle')}</h3>
            <ul className="divide-y divide-border/60 dark:divide-border-dark/60">
                {packs.map((pack) => {
                    const bonus = packBonusPercent(pack);
                    return (
                        <li
                            key={pack.id}
                            className="flex items-baseline justify-between gap-4 py-2 text-sm"
                        >
                            <span className="text-text dark:text-text-dark">
                                {t('credits', { count: pack.credits })}
                                {bonus > 0 ? (
                                    <span className="ms-2 text-xs text-emerald-600 dark:text-emerald-400">
                                        {tBilling('packBonus', { percent: bonus })}
                                    </span>
                                ) : null}
                            </span>
                            <span className="font-medium text-text dark:text-text-dark">
                                {formatMoneyCents(
                                    pack.priceCents,
                                    pack.currency,
                                    locale,
                                    WITHOUT_EMPTY_CENTS,
                                )}
                            </span>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

function PaygCard({ payg }: { payg: CreditsPricing['payg'] }) {
    const t = useTranslations('dashboard.settings.billing.payg');
    const dollars = useDollars();

    return (
        <section className={CARD} data-testid="price-list-payg">
            <h3 className={CARD_TITLE}>{t('tiersTitle')}</h3>
            <PaygTierList tiers={payg.tiers} testId="price-list-payg-tiers" />
            <p className={NOTE}>
                {t('invoiceThreshold', { amount: dollars(payg.invoiceThresholdCents) })}
            </p>
        </section>
    );
}

/** Whether the fixed prices are what a run is charged. An older API does not say, so neither do we. */
function SettlementNote({ mode }: { mode: CreditsPricing['settlementMode'] }) {
    const t = usePriceListTexts();
    const isReference = mode === 'provider_cost';
    const isCharged = mode === 'price_list';

    if (!isReference && !isCharged) {
        return null;
    }
    return (
        <p
            data-testid={isReference ? 'price-list-reference' : 'price-list-charged'}
            className="flex items-start gap-2 rounded-lg border border-border bg-surface p-3 text-sm text-text dark:border-border-dark dark:bg-surface-dark dark:text-text-dark"
        >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
            <span>{isReference ? t('reference') : t('charged')}</span>
        </p>
    );
}

function PricesCard({ pricing }: { pricing: CreditsPricing }) {
    const t = usePriceListTexts();
    const entries = pricing.priceList?.entries ?? [];
    const hasEarlierVersions = (pricing.priceList?.versions ?? []).length > 1;

    if (entries.length === 0) {
        return null;
    }
    return (
        <section className={CARD} data-testid="price-list-prices">
            <h3 className={CARD_TITLE}>{t('pricesTitle')}</h3>
            <CreditPriceTable entries={entries} />
            <div className={`space-y-1 ${NOTE}`}>
                <p>{t('ownAccounts')}</p>
                {hasEarlierVersions ? <p>{t('earlierVersions')}</p> : null}
            </div>
            <Link
                href={ROUTES.DASHBOARD_USAGE_COSTS}
                data-testid="price-list-model-costs"
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
                {t('modelCosts')}
                <ArrowRight className="h-3 w-3 rtl:rotate-180" aria-hidden="true" />
            </Link>
        </section>
    );
}

function LoadError() {
    const t = usePriceListTexts();
    const router = useRouter();
    const [isRetrying, startRetry] = useTransition();
    const retry = () => {
        startRetry(() => router.refresh());
    };

    return (
        <div
            role="alert"
            data-testid="price-list-load-error"
            className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/5 p-4 text-sm text-text dark:text-text-dark"
        >
            <AlertCircle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <span>{t('loadError')}</span>
            <Button
                variant="secondary"
                className="text-xs"
                loading={isRetrying}
                data-testid="price-list-retry"
                onClick={retry}
            >
                {t('retry')}
            </Button>
        </div>
    );
}

function Prices({ pricing }: { pricing: CreditsPricing }) {
    const hasPrices = (pricing.priceList?.entries ?? []).length > 0;
    return (
        <>
            {hasPrices ? <SettlementNote mode={pricing.settlementMode} /> : null}
            <WorthCard pricing={pricing} />
            <PricesCard pricing={pricing} />
            <div className="grid gap-4 sm:grid-cols-2">
                {pricing.packs.length > 0 ? <PacksCard packs={pricing.packs} /> : null}
                {pricing.payg.tiers.length > 0 ? <PaygCard payg={pricing.payg} /> : null}
            </div>
        </>
    );
}

/** `/settings/billing/price-list` (AW-17 §6.4). `pricing` is null when it could not be read. */
export function CreditPriceList({ pricing }: { pricing: CreditsPricing | null }) {
    const t = usePriceListTexts();
    const tBilling = useTranslations('dashboard.settings.billing.paymentMethod');

    return (
        <div className="space-y-6" data-testid="credit-price-list">
            <div>
                <Link
                    href={ROUTES.DASHBOARD_SETTINGS_BILLING}
                    data-testid="price-list-back"
                    className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text dark:text-text-muted-dark dark:hover:text-text-dark"
                >
                    <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
                    {tBilling('backToBilling')}
                </Link>
                <h2 className="mt-2 text-xl font-semibold text-text dark:text-text-dark">
                    {t('title')}
                </h2>
                <p className="text-sm text-text-muted dark:text-text-muted-dark">{t('subtitle')}</p>
                {pricing ? <VersionLine pricing={pricing} /> : null}
            </div>
            {pricing ? <Prices pricing={pricing} /> : <LoadError />}
        </div>
    );
}
