/**
 * The share of a cap a spend has used, in percent, the way a person reads it: rounded to
 * `fractionDigits` decimals, never capped above, and never written as the whole cap while the
 * spend is still below it ($99.60 of $100 is 99%, not 100%). 0 without a cap.
 */
export function shownShareOfCap(spentCents: number, capCents: number, fractionDigits = 0): number {
	if (capCents <= 0) {
		return 0;
	}
	const scale = 10 ** fractionDigits;
	// From whole cents first: 12550 / 10000 * 100 is 125.49999999999999 in floating point.
	const share = Math.round((spentCents * 100 * scale) / capCents) / scale;
	const belowCap = spentCents < capCents;
	if (belowCap && share >= 100) {
		return (100 * scale - 1) / scale;
	}
	return share;
}
