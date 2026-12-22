/**
 * The usage Ever Platform reports for one answer: the tokens, and the credits
 * it debited the organization (1 credit = 1 US cent). A whole answer carries
 * it in `usage`; a stream in its last chunk, sent because the request set
 * `stream_options.include_usage`.
 */
export interface EverAiUsage {
	readonly promptTokens: number;
	readonly completionTokens: number;
	readonly totalTokens: number;
	/** The credits debited; absent when Ever Platform did not state them. */
	readonly credits?: number;
}

function count(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

/** The usage of an answer's `usage` object, or `null` when it is not one. */
export function usageOf(value: unknown): EverAiUsage | null {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
	const record = value as Record<string, unknown>;
	const promptTokens = count(record.prompt_tokens);
	const completionTokens = count(record.completion_tokens);
	const totalTokens = count(record.total_tokens) || promptTokens + completionTokens;
	const credits = record.credits;
	return {
		promptTokens,
		completionTokens,
		totalTokens,
		...(typeof credits === 'number' && Number.isFinite(credits) && credits >= 0 ? { credits } : {})
	};
}

/** The usage of a whole answer's body, or `null`. */
export function usageOfAnswer(bodyText: string): EverAiUsage | null {
	try {
		const parsed: unknown = JSON.parse(bodyText);
		return typeof parsed === 'object' && parsed !== null
			? usageOf((parsed as Record<string, unknown>).usage)
			: null;
	} catch {
		return null;
	}
}

/** The longest line kept while waiting for its end (a chunk of an answer can be long). */
const MAX_LINE_CHARS = 4 * 1024 * 1024;

/** Whether a stream chunk carries part of the answer (text, a refusal, a tool call) or how it finished. */
function startsAnswer(chunk: Record<string, unknown>): boolean {
	const choices = Array.isArray(chunk.choices) ? chunk.choices : [];
	return choices.some((choice: unknown) => {
		if (typeof choice !== 'object' || choice === null) return false;
		const { delta, finish_reason: finish } = choice as { delta?: unknown; finish_reason?: unknown };
		if (typeof finish === 'string') return true;
		if (typeof delta !== 'object' || delta === null) return false;
		const { content, refusal, tool_calls: toolCalls } = delta as Record<string, unknown>;
		return (
			(typeof content === 'string' && content !== '') ||
			(typeof refusal === 'string' && refusal !== '') ||
			(Array.isArray(toolCalls) && toolCalls.length > 0)
		);
	});
}

/**
 * Passes a chat completion stream on, line by line, and reports its usage
 * chunk (`onUsage`) and an error chunk (`onError`, with whether part of the
 * answer had reached the caller before it).
 *
 * Until the answer starts (text, a refusal, a tool call, a finish reason, the
 * usage or the end), the lines are held back: a first chunk that carries only
 * the role, followed by an error (`unsupported_by_model`, a model that could
 * not be reached), never reaches the caller, so the AI facade can still answer
 * with the own keys. Every other line is passed on as it came.
 */
export function tapStreamUsage(
	body: ReadableStream<Uint8Array>,
	onUsage: (usage: EverAiUsage) => void,
	onError?: (error: Record<string, unknown>, answerStarted: boolean) => void
): ReadableStream<Uint8Array> {
	const decoder = new TextDecoder();
	const encoder = new TextEncoder();
	let pending = '';
	let started = false;
	let held: string[] = [];
	/** The rest of a line too long to read is passed on as it comes, unread. */
	let skipping = false;

	/** What a line is: part of the answer (or its end), an error, or nothing yet (the role, a keep-alive). */
	const readLine = (line: string): 'answer' | 'error' | 'nothing' => {
		const trimmed = line.trim();
		if (!trimmed.startsWith('data:')) return 'nothing';
		const data = trimmed.slice('data:'.length).trim();
		if (data === '[DONE]') return 'answer';
		if (started && !data.includes('"usage"') && !data.includes('"error"')) return 'answer';
		let parsed: unknown;
		try {
			parsed = JSON.parse(data);
		} catch {
			// Not JSON: not a chunk this reads; passed on.
			return 'answer';
		}
		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return 'answer';
		const record = parsed as Record<string, unknown>;
		const error = record.error;
		if (typeof error === 'object' && error !== null && !Array.isArray(error)) {
			onError?.(error as Record<string, unknown>, started);
			return 'error';
		}
		const usage = usageOf(record.usage);
		if (usage) onUsage(usage);
		return usage || startsAnswer(record) ? 'answer' : 'nothing';
	};

	return body.pipeThrough(
		new TransformStream<Uint8Array, Uint8Array>({
			transform(chunk, controller) {
				const out = (text: string) => controller.enqueue(encoder.encode(text));
				const pass = (line: string) => {
					if (skipping) {
						skipping = false;
						out(`${line}\n`);
						return;
					}
					const kind = readLine(line);
					if (started) {
						out(`${line}\n`);
						return;
					}
					if (kind === 'error') {
						// Nothing of the answer reached the caller: the role chunk before it is dropped.
						started = true;
						held = [];
						out(`${line}\n`);
					} else if (kind === 'answer') {
						started = true;
						out(`${[...held, line].join('\n')}\n`);
						held = [];
					} else {
						held.push(line);
					}
				};
				pending += decoder.decode(chunk, { stream: true });
				let newline = pending.indexOf('\n');
				while (newline >= 0) {
					const line = pending.slice(0, newline);
					pending = pending.slice(newline + 1);
					pass(line);
					newline = pending.indexOf('\n');
				}
				if (pending.length > MAX_LINE_CHARS) {
					// Too long to read: what was held, then the line as it comes.
					if (!started) out(held.length > 0 ? `${held.join('\n')}\n` : '');
					started = true;
					held = [];
					out(pending);
					pending = '';
					skipping = true;
				}
			},
			flush(controller) {
				const out = (text: string) => controller.enqueue(encoder.encode(text));
				pending += decoder.decode();
				const last = pending;
				pending = '';
				if (last && !skipping) readLine(last);
				const lines = started ? [] : held;
				held = [];
				started = true;
				if (lines.length > 0) out(`${lines.join('\n')}\n`);
				if (last) out(last);
			}
		})
	);
}
