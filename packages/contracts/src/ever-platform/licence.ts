/**
 * The licence and the members of a self-hosted installation, as Settings →
 * Ever Platform → Membership shows them.
 *
 * Everything here is a suggestion. Nothing in Ever Works reads these values to
 * refuse, hold or slow down anything: a self-hosted installation works in full
 * with no account, no membership and no connection, for any number of members and
 * agents. Its members are counted to be shown, and that number is compared with
 * nothing. Only the owners and administrators of an installation see them, and
 * an installation operated by Ever (`state: 'cloud'`) shows nothing at all,
 * because its plan has seats of its own.
 */

import type { EverAiSummaryView } from './ever-ai.js';

/**
 * The number of Ever Platform members a membership includes. It says nothing about
 * the members of an installation, which are unlimited.
 *
 * @deprecated Ever Works no longer reads it. Kept for users of this package.
 */
export const EVER_LICENCE_INCLUDED_MEMBERS = 25;

/**
 * What each further Ever Platform member costs a month, in US dollars.
 *
 * @deprecated Ever Works no longer reads it. Kept for users of this package.
 */
export const EVER_LICENCE_EXTRA_MEMBER_MONTHLY_USD = 5;

/**
 * A dismissed members notice returned no sooner than this many days later.
 *
 * @deprecated There is no members notice. Kept for users of this package.
 */
export const EVER_LICENCE_NOTICE_SNOOZE_DAYS = 30;

/** Where an organization on Ever Platform is managed. */
export const EVER_PLATFORM_APP_ORIGIN = 'https://app.ever.co';

/** The page that lists the licences of Ever Works. */
export const EVER_WORKS_LICENCES_URL = 'https://ever.works/pricing';

/** The page of this installation's web app where it is connected (Settings → Ever Platform). */
export const EVER_PLATFORM_SETTINGS_PATH = '/settings/ever-platform';

/**
 * Where the installation stands:
 *
 * - `cloud`: operated by Ever. Nothing is shown.
 * - `not_connected`: self-hosted, not connected to Ever Platform.
 * - `no_licence`: connected, and no licence is known to the installation.
 * - `covered`: a membership, for any number of members.
 * - `over`: answered by earlier versions only, for a membership that named fewer
 *   members than the installation had. It means the same as `covered`.
 */
export const EVER_LICENCE_STATES = ['cloud', 'not_connected', 'no_licence', 'covered', 'over'] as const;
export type EverLicenceState = (typeof EVER_LICENCE_STATES)[number];

/**
 * What the person asking can do about the connection:
 *
 * - `connect`: a platform administrator, on an installation that has the Ever
 *   Connect module loaded: Settings → Ever Platform has the form for a code.
 * - `enable_module`: a platform administrator, but the module is not loaded:
 *   the operator sets `EVER_CONNECT_ENABLED=true` first.
 * - `ask_admin`: connecting is the platform administrator's, not this person's.
 * - `none`: already connected, or an installation operated by Ever.
 */
export const EVER_LICENCE_CONNECT_ACTIONS = ['connect', 'enable_module', 'ask_admin', 'none'] as const;
export type EverLicenceConnectAction = (typeof EVER_LICENCE_CONNECT_ACTIONS)[number];

/** The licence the installation's verified entitlement document names. */
export interface EverLicenceView {
	/** Certificate ids (`EVER-WORKS-SB-1A2B3C4D`), sorted. Empty for a subscription, which has none. */
	readonly ids: readonly string[];
	readonly planCode: string;
	readonly tier: string;
}

/** `GET /api/ever-connect/licence-summary` (owners and administrators only). */
export interface EverLicenceSummaryView {
	/** `false` on an installation operated by Ever. */
	readonly selfHosted: boolean;
	/** Whether the installation is connected to Ever Platform. */
	readonly connected: boolean;
	readonly licence: EverLicenceView | null;
	readonly members: {
		/** People and active agents of the workspace: the number the Billing page counts as seats. */
		readonly used: number;
		/**
		 * Always `null`: no number limits the members of a self-hosted
		 * installation. Earlier versions answered the number a membership names.
		 */
		readonly covered: number | null;
	};
	readonly state: EverLicenceState;
	/** What the person asking can do about the connection. */
	readonly connectAction: EverLicenceConnectAction;
	/**
	 * Ever AI on this installation (hosted chat completions Ever Platform pays
	 * for): absent on an installation operated by Ever, and on one whose API
	 * does not know it yet.
	 */
	readonly everAi?: EverAiSummaryView;
	readonly links: {
		/** A path inside this installation's web app. */
		readonly connect: string;
		/** The organization's billing page on Ever Platform. */
		readonly addMembers: string;
		/** The licences of Ever Works. */
		readonly pricing: string;
	};
}

export interface EverLicenceStateInput {
	readonly cloud: boolean;
	readonly connected: boolean;
	readonly hasLicence: boolean;
	/** @deprecated Not read: the number of members changes no state. */
	readonly used?: number;
	/** @deprecated Not read: the number of members changes no state. */
	readonly covered?: number | null;
}

/** The state of an installation. The number of its members plays no part in it. */
export function everLicenceStateOf(input: EverLicenceStateInput): EverLicenceState {
	if (input.cloud) return 'cloud';
	if (!input.connected) return 'not_connected';
	if (!input.hasLicence) return 'no_licence';
	return 'covered';
}

/**
 * The number of members a document's `limits.members` says the licence covers:
 * a whole number of zero or more. `-1` (unlimited as far as the document says),
 * a missing value and anything else are `null`: unknown.
 *
 * @deprecated Those are members on Ever Platform, never of an installation, and
 * Ever Works no longer reads the number. Kept for users of this package.
 */
export function everLicenceCoveredMembers(limit: unknown): number | null {
	return typeof limit === 'number' && Number.isSafeInteger(limit) && limit >= 0 ? limit : null;
}

/**
 * The members notice an owner or administrator saw in earlier versions.
 *
 * @deprecated There is no members notice. Kept for users of this package.
 */
export type EverLicenceNotice =
	| {
			/** A licence that covers fewer members than the installation has. */
			readonly kind: 'over_licence';
			readonly used: number;
			readonly covered: number;
			/** Members beyond the licence. */
			readonly gap: number;
			readonly pricePerMemberUsd: number;
	  }
	| {
			/** No licence, and more members than a licence includes. */
			readonly kind: 'no_licence';
			readonly used: number;
			readonly included: number;
			/** Members beyond the number a licence includes. */
			readonly gap: number;
			readonly pricePerMemberUsd: number;
	  };

/**
 * Always `null`: the members of a self-hosted installation are unlimited, so
 * there is nothing to say about their number, whatever version answered the
 * summary.
 *
 * @deprecated There is no members notice. Kept for users of this package.
 */
export const everLicenceNoticeOf: (
	summary: Pick<EverLicenceSummaryView, 'state' | 'members'>
) => EverLicenceNotice | null = () => null;

/**
 * What earlier versions kept when a person dismissed the members notice.
 *
 * @deprecated There is no members notice. Kept for users of this package.
 */
export interface EverLicenceNoticeDismissal {
	readonly kind: EverLicenceNotice['kind'];
	/** The gap the notice named when it was dismissed. */
	readonly gap: number;
	/** When it was dismissed (ISO 8601). */
	readonly at: string;
}

/**
 * What to keep for a notice dismissed at `now`.
 *
 * @deprecated There is no members notice. Kept for users of this package.
 */
export function everLicenceNoticeDismissalOf(
	notice: EverLicenceNotice,
	now: Date = new Date()
): EverLicenceNoticeDismissal {
	return { kind: notice.kind, gap: notice.gap, at: now.toISOString() };
}

/**
 * Whether a notice stays hidden because the person dismissed it. It returns
 * only when both hold: {@link EVER_LICENCE_NOTICE_SNOOZE_DAYS} have passed, and
 * the gap is larger than the one dismissed. A dismissal of the other kind of
 * notice, or one that cannot be read, hides nothing.
 *
 * @deprecated There is no members notice. Kept for users of this package.
 */
export function isEverLicenceNoticeDismissed(
	notice: EverLicenceNotice,
	dismissal: EverLicenceNoticeDismissal | null | undefined,
	now: Date = new Date()
): boolean {
	if (!dismissal || dismissal.kind !== notice.kind) return false;
	const at = Date.parse(dismissal.at);
	if (!Number.isFinite(at) || !Number.isFinite(dismissal.gap)) return false;
	const snoozeMs = EVER_LICENCE_NOTICE_SNOOZE_DAYS * 24 * 60 * 60 * 1000;
	if (now.getTime() - at < snoozeMs) return true;
	return notice.gap <= dismissal.gap;
}

/**
 * A dismissal read back from storage, or `null` when the stored text is not one.
 *
 * @deprecated There is no members notice. Kept for users of this package.
 */
export function parseEverLicenceNoticeDismissal(raw: string | null | undefined): EverLicenceNoticeDismissal | null {
	if (!raw) return null;
	try {
		const value = JSON.parse(raw) as Partial<EverLicenceNoticeDismissal> | null;
		if (!value || typeof value !== 'object') return null;
		if (value.kind !== 'over_licence' && value.kind !== 'no_licence') return null;
		if (typeof value.gap !== 'number' || !Number.isFinite(value.gap)) return null;
		if (typeof value.at !== 'string' || !Number.isFinite(Date.parse(value.at))) return null;
		return { kind: value.kind, gap: value.gap, at: value.at };
	} catch {
		return null;
	}
}

/** A handle of an Ever organization, as it may appear in an address. */
const EVER_HANDLE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

/** The billing page of an organization on Ever Platform, or its home when the handle is not known. */
export function everPlatformBillingUrl(handle: string | null | undefined): string {
	return handle && EVER_HANDLE.test(handle)
		? `${EVER_PLATFORM_APP_ORIGIN}/o/${handle}/billing`
		: EVER_PLATFORM_APP_ORIGIN;
}
