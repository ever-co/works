/** The Work kinds whose site has a home page copy of its own. */
export type WorkSiteContentKind = 'blog' | 'landing-page' | 'website' | 'knowledge-base';

/** Every part of the copy a person can edit, in the order the home page shows it. */
export const WORK_SITE_SECTIONS = [
	'hero',
	'features',
	'steps',
	'testimonials',
	'pricing',
	'faq',
	'finalCta',
	'about'
] as const;

export type WorkSiteSection = (typeof WORK_SITE_SECTIONS)[number];

/** The icons the site templates have for a feature. */
export const WORK_SITE_FEATURE_ICONS = ['Zap', 'ShieldCheck', 'Sparkles', 'BarChart3', 'Puzzle', 'Headphones'] as const;

export interface WorkSiteLink {
	label: string;
	href: string;
}

export interface WorkSiteHero {
	badge?: string | null;
	title: string;
	highlight: string;
	subtitle: string;
	primary?: WorkSiteLink | null;
	/** `null` on a save takes the second button away. */
	secondary?: WorkSiteLink | null;
}

export interface WorkSiteFeature {
	icon?: string | null;
	title: string;
	description: string;
}

export interface WorkSiteStep {
	title: string;
	description: string;
}

export interface WorkSiteTestimonial {
	quote: string;
	author: string;
	role: string;
}

export interface WorkSitePlan {
	name: string;
	price: string;
	period?: string | null;
	description: string;
	features: string[];
	/** Left out on a new plan, the plan gets the button of the Work's kind. */
	cta?: WorkSiteLink | null;
	highlighted?: boolean;
}

export interface WorkSiteFaq {
	question: string;
	answer: string;
}

export interface WorkSiteValue {
	title: string;
	description: string;
}

/**
 * The copy of a Work's home page (and its About page), as `site.yml` of the data repository holds
 * it, without the menus, the footer and the other parts the platform fills in. A section the stored
 * copy does not have is absent. Entries may carry keys this contract does not name: send them back
 * as they were read.
 */
export interface WorkSiteContent {
	name: string;
	tagline: string;
	description: string;
	author: string;
	hero?: WorkSiteHero;
	features?: { eyebrow: string; title: string; subtitle: string; items: WorkSiteFeature[] };
	steps?: { eyebrow: string; title: string; subtitle: string; items: WorkSiteStep[] };
	testimonials?: { eyebrow: string; title: string; items: WorkSiteTestimonial[] };
	pricing?: { eyebrow: string; title: string; subtitle: string; plans: WorkSitePlan[] };
	faq?: { title: string; items: WorkSiteFaq[] };
	finalCta?: { title: string; subtitle: string; primary?: WorkSiteLink | null };
	about?: { eyebrow?: string | null; title: string; body: string[]; values?: WorkSiteValue[] };
}

/** Answer of `GET /api/works/:id/site-content`. */
export interface WorkSiteContentResponse {
	status: 'success';
	kind: WorkSiteContentKind;
	/** `null` while no run has written the copy yet. */
	content: WorkSiteContent | null;
	/** Names the stored copy this answer was read from. A save sends it back. */
	version: string | null;
}

/** Body of `PUT /api/works/:id/site-content`. */
export interface SaveWorkSiteContentRequest {
	content: WorkSiteContent;
	/** The `version` the edited copy was read with. */
	version: string;
	/** Propose the change as a pull request instead of publishing it. */
	createPullRequest?: boolean;
}

export interface WorkSiteContentPullRequest {
	number: number;
	url: string;
	branch: string;
}

/** Answer of `PUT /api/works/:id/site-content`. */
export interface SaveWorkSiteContentResponse {
	status: 'success';
	kind: WorkSiteContentKind;
	/** The copy as it was saved, or as the pull request proposes it. */
	content: WorkSiteContent;
	/** The version of the published copy: unchanged after a pull request. */
	version: string;
	/** `false` when the sent copy says what the stored one says already. */
	changed: boolean;
	pullRequest: WorkSiteContentPullRequest | null;
}

/** The `code` of a refused read or save of the home page copy. */
export const WORK_SITE_CONTENT_ERROR_CODES = {
	/** Another person, a run or a commit changed the copy after it was read: `409`. */
	CHANGED_MEANWHILE: 'SITE_CONTENT_CHANGED',
	/** Nothing was generated yet, so there is no copy to change: `409`. */
	NOT_GENERATED: 'SITE_CONTENT_NOT_GENERATED',
	/** The sent copy breaks a rule; `field` names where: `400`. */
	INVALID: 'SITE_CONTENT_INVALID',
	/** `site.yml` was edited by hand into something that is no YAML: `422`. */
	UNREADABLE: 'SITE_CONTENT_UNREADABLE',
	/** The change is on a branch, but the Work's checks let no pull request open: `409`. */
	PULL_REQUEST_WITHHELD: 'SITE_CONTENT_PULL_REQUEST_WITHHELD'
} as const;

export type WorkSiteContentErrorCode =
	(typeof WORK_SITE_CONTENT_ERROR_CODES)[keyof typeof WORK_SITE_CONTENT_ERROR_CODES];

/** Far above what a section is laid out for: a guard against a broken client, no design rule. */
export const WORK_SITE_CONTENT_LIMITS = { line: 300, paragraph: 5000, address: 2000, entries: 50 } as const;

const SAFE_LINK_SCHEMES: ReadonlySet<string> = new Set(['http:', 'https:', 'mailto:', 'tel:', 'sms:']);

/** True for a page of the site itself, or an address a browser opens without running anything. */
export function isSafeSiteHref(href: string): boolean {
	// Browsers drop blanks and control characters from an address before they read it.
	const address = href.replace(/[\u0000-\u0020\u007f-\u00a0]/g, '');
	const scheme = /^[a-z][a-z0-9+.-]*:/i.exec(address);
	if (!scheme) {
		return true;
	}
	return SAFE_LINK_SCHEMES.has(scheme[0].toLowerCase());
}
