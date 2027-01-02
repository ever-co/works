/**
 * "Needs a look", said in the reader's language: next to the English `title`
 * and `detail` an item may carry `message`, a stable code with the plain facts
 * of that same sentence. A client that knows the code writes the sentence
 * itself; any other client keeps showing `title` and `detail`.
 *
 * The facts are the ones the sentence already holds, never one more: what a
 * member of the Fleet may not read there must not appear here either.
 */

/** Longest text a fact may hold, the same as a title. */
export const NEEDS_A_LOOK_MAX_FACT_LENGTH = 200;
/** Most names a list of facts may hold. */
export const NEEDS_A_LOOK_MAX_FACT_NAMES = 20;

/**
 * The facts of every code. A trailing `?` marks a fact the producer does not always know.
 * Sizes are bytes unless the name says otherwise, money is cents, `until` is an ISO-8601 instant.
 */
const FACTS_OF_MESSAGE = {
	/** `detail` is fixed: the node refuses new work. */
	'disk-critical': { freeBytes: 'number', floorBytes: 'number', percent: 'number?' },
	'disk-low': { freeBytes: 'number', percent: 'number?' },
	/** `detail` is what the provider said, in its own words. */
	'model-limit': { provider: 'text', until: 'text' },
	/** Several models wait, these are the facts of the first. `detail` as above. */
	'model-limits': { provider: 'text', until: 'text' },
	/** In percent. `detail` is what the node said, in its own words, for this code and the next two. */
	'cpu-above-ceiling': { value: 'number', limit: 'number' },
	'memory-above-ceiling': { valueMb: 'number', limitMb: 'number' },
	'disk-below-floor': { freeBytes: 'number', floorBytes: 'number' },
	'work-paused': { reason: 'text?' },
	quarantined: { name: 'text', reason: 'text?', command: 'text' },
	'upgrade-required': { name: 'text', version: 'text?', minVersion: 'text?', command: 'text' },
	'reports-health-only': { name: 'text', command: 'text' },
	'helper-changed': { name: 'text', command: 'text' },
	'helper-reduced-trust': { name: 'text' },
	/** `more`: the runs before these were not read. `cause`: a code of `RUN_FAILED_CAUSES`. */
	'runs-failed': { name: 'text', count: 'number', more: 'boolean', cause: 'text?' },
	/** `next`: a code of `AGENT_NOT_READY_NEXT`. The lists hold the names of the Agent CLIs. */
	'agent-not-ready': {
		name: 'text',
		next: 'text',
		notInstalled: 'names?',
		sessionExpired: 'names?',
		signedOut: 'names?',
		accessDenied: 'names?',
		limitReached: 'names?',
		tooOld: 'names?',
		unsupported: 'names?'
	},
	/** `agent` or `provider` says who waits. `prompt` is for the owner only. `detail` is the title of the session. */
	'session-waiting': { name: 'text', agent: 'text?', provider: 'text?', prompt: 'text?' },
	'sessions-ended': { name: 'text', count: 'number' },
	'schedule-missed': { name: 'text', schedule: 'text?', paused: 'boolean', pauseAfter: 'number' },
	'schedule-failed': {
		name: 'text',
		schedule: 'text?',
		count: 'number',
		paused: 'boolean',
		pauseAfter: 'number'
	},
	/** `hourlyCents` is left out when the machine bills nothing. */
	'machine-unclaimed': { name: 'text', provider: 'text', hourlyCents: 'number?', currency: 'text' },
	'machine-gone': { name: 'text', provider: 'text' },
	'machine-refused': { name: 'text', provider: 'text' },
	/** `detail` is what the provider said, in its own words. */
	'machine-failed': { name: 'text' },
	/** `provider` and its price are there when the machine bills while it is off. */
	'machine-powered-off': {
		name: 'text',
		hours: 'number',
		billsWhileOff: 'boolean',
		provider: 'text?',
		hourlyCents: 'number?',
		currency: 'text?'
	},
	'machine-idle': {
		name: 'text',
		hours: 'number',
		idleCents: 'number?',
		hourlyCents: 'number',
		currency: 'text'
	},
	'machine-not-enrolled': {
		name: 'text',
		minutes: 'number',
		provider: 'text',
		hourlyCents: 'number',
		currency: 'text'
	},
	/** `reason`: a code of `JOB_WITHOUT_RUNNER_REASONS`. `subject`: the label, runner or repository it is about. */
	'job-without-runner': {
		repository: 'text',
		job: 'text',
		run: 'number?',
		reason: 'text',
		subject: 'text?'
	},
	'runner-stopped': { runner: 'text', target: 'text', minutes: 'number' }
} as const;

/** What an Agent run could not get past, as the node classified it. */
export const RUN_FAILED_CAUSES = [
	'disk-full',
	'network',
	'auth-refused',
	'ref-not-found',
	'timeout',
	'repository-cache-corrupt',
	'permission-denied'
] as const;

export type RunFailedCause = (typeof RUN_FAILED_CAUSES)[number];

/** What to do on a computer that can run no Agent. */
export const AGENT_NOT_READY_NEXT = ['install', 'sign-in', 'open'] as const;

export type AgentNotReadyNext = (typeof AGENT_NOT_READY_NEXT)[number];

/** Why no runner takes a workflow job. */
export const JOB_WITHOUT_RUNNER_REASONS = [
	'missing-label',
	'runner-offline',
	'wrong-scope',
	'all-busy',
	'not-taken'
] as const;

export type JobWithoutRunnerReason = (typeof JOB_WITHOUT_RUNNER_REASONS)[number];

type FactsOfMessage = typeof FACTS_OF_MESSAGE;

export type NeedsALookMessageCode = keyof FactsOfMessage;

interface FactTypes {
	number: number;
	text: string;
	boolean: boolean;
	names: readonly string[];
}

type FactType<Kind> = Kind extends `${infer Known extends keyof FactTypes}?`
	? FactTypes[Known]
	: Kind extends keyof FactTypes
		? FactTypes[Kind]
		: never;

type OptionalFacts<Facts> = {
	[Name in keyof Facts]: Facts[Name] extends `${string}?` ? Name : never;
}[keyof Facts];

export type NeedsALookFacts<Code extends NeedsALookMessageCode> = {
	readonly [Name in Exclude<keyof FactsOfMessage[Code], OptionalFacts<FactsOfMessage[Code]>>]: FactType<
		FactsOfMessage[Code][Name]
	>;
} & {
	readonly [Name in OptionalFacts<FactsOfMessage[Code]>]?: FactType<FactsOfMessage[Code][Name]>;
};

/** One code with its own facts: narrowing on `code` types the facts. */
export type NeedsALookMessage = {
	[Code in NeedsALookMessageCode]: { readonly code: Code; readonly facts: NeedsALookFacts<Code> };
}[NeedsALookMessageCode];

export function isNeedsALookMessageCode(value: unknown): value is NeedsALookMessageCode {
	return typeof value === 'string' && Object.prototype.hasOwnProperty.call(FACTS_OF_MESSAGE, value);
}

function readText(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	const text = value.trim();
	if (text.length === 0) return undefined;
	if (text.length <= NEEDS_A_LOOK_MAX_FACT_LENGTH) return text;
	return `${text.slice(0, NEEDS_A_LOOK_MAX_FACT_LENGTH - 1)}…`;
}

function readNames(value: unknown): string[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const names = value.map(readText).filter((name): name is string => name !== undefined);
	return names.length > 0 ? names.slice(0, NEEDS_A_LOOK_MAX_FACT_NAMES) : undefined;
}

function readFact(kind: string, value: unknown): unknown {
	switch (kind.replace('?', '')) {
		case 'number':
			return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
		case 'boolean':
			return typeof value === 'boolean' ? value : undefined;
		case 'names':
			return readNames(value);
		default:
			return readText(value);
	}
}

/**
 * Validate and clip the message of an item. Returns null for an unknown code or
 * a missing fact, so a client falls back to `title` and `detail` and never writes
 * half a sentence. A fact the code does not name is left out.
 */
export function normalizeNeedsALookMessage(value: unknown): NeedsALookMessage | null {
	if (!value || typeof value !== 'object') return null;
	const { code, facts } = value as { code?: unknown; facts?: unknown };
	if (!isNeedsALookMessageCode(code) || !facts || typeof facts !== 'object') return null;

	const known: Record<string, unknown> = {};
	for (const [name, kind] of Object.entries<string>(FACTS_OF_MESSAGE[code])) {
		const fact = readFact(kind, (facts as Record<string, unknown>)[name]);
		if (fact !== undefined) {
			known[name] = fact;
			continue;
		}
		if (!kind.endsWith('?')) return null;
	}
	return { code, facts: known } as unknown as NeedsALookMessage;
}
