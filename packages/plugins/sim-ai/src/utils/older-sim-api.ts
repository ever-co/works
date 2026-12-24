import { SimStudioError } from 'simstudio-ts-sdk';

/** The Sim server a client sends to: its base URL without a trailing slash, and the key it sends. */
export interface SimServer {
	baseUrl: string;
	apiKey: string;
}

/** A synchronous run as the route before the v2 API answers it (what simstudio-ts-sdk 0.1.x returned). */
export interface OlderExecutionResult {
	success: boolean;
	output?: unknown;
	error?: string;
}

export interface WorkflowDeploymentState {
	isDeployed: boolean;
	needsRedeployment: boolean;
}

interface SendOptions {
	method: 'GET' | 'POST';
	body?: string;
	timeoutMs: number;
}

interface ErrorAnswer {
	error?: unknown;
	code?: string;
}

interface ErrorEnvelope {
	code?: string;
	message?: string;
}

const NOT_FOUND = 404;
const TOO_MANY_REQUESTS = 429;
const READ_TIMEOUT_MS = 30_000;

/**
 * A 404 that carries none of Sim's error codes: the server has no such route, which is how a Sim
 * from before the v2 API answers `/api/v2/...`. A v2 server answers a missing workflow with
 * `{ error: { code: 'NOT_FOUND' } }` instead, so that one is never taken for a missing route.
 */
export function isUnknownRoute(error: unknown): boolean {
	if (!(error instanceof SimStudioError)) {
		return false;
	}
	const isNotFound = error.status === NOT_FOUND;
	const hasNoCode = error.code === undefined;
	return isNotFound && hasNoCode;
}

export function isNotFoundAnswer(error: unknown): boolean {
	if (!(error instanceof SimStudioError)) {
		return false;
	}
	return error.status === NOT_FOUND;
}

/**
 * Runs a workflow the way simstudio-ts-sdk 0.1.x did, for a Sim server from before the v2 API:
 * POST `/api/workflows/{id}/execute` with the input fields at the top level of the body.
 */
export async function executeOnOlderRoute(
	server: SimServer,
	workflowId: string,
	input: object,
	timeoutMs: number
): Promise<OlderExecutionResult> {
	const url = `${server.baseUrl}/api/workflows/${encodeURIComponent(workflowId)}/execute`;
	const body = JSON.stringify({ ...input });
	const response = await sendToServer(url, server.apiKey, { method: 'POST', body, timeoutMs });
	if (!response.ok) {
		throw await errorFromAnswer(response);
	}
	return (await response.json()) as OlderExecutionResult;
}

/** Reads whether the workflow is deployed through the v2 API, without starting a run. */
export async function readV2Deployment(server: SimServer, workflowId: string): Promise<WorkflowDeploymentState> {
	const url = `${server.baseUrl}/api/v2/workflows/${encodeURIComponent(workflowId)}/deployment`;
	const response = await sendToServer(url, server.apiKey, { method: 'GET', timeoutMs: READ_TIMEOUT_MS });
	if (!response.ok) {
		throw await errorFromAnswer(response);
	}
	const answer = (await response.json()) as { data?: Partial<WorkflowDeploymentState> };
	const data = answer.data ?? {};
	return {
		isDeployed: data.isDeployed === true,
		needsRedeployment: data.needsRedeployment === true
	};
}

async function sendToServer(url: string, apiKey: string, options: SendOptions): Promise<Response> {
	const headers: Record<string, string> = { 'X-API-Key': apiKey };
	if (options.body !== undefined) {
		headers['Content-Type'] = 'application/json';
	}
	try {
		return await fetch(url, {
			method: options.method,
			headers,
			body: options.body,
			// fetch keeps a custom header such as X-API-Key when it follows a redirect to another host.
			redirect: 'manual',
			signal: AbortSignal.timeout(options.timeoutMs)
		});
	} catch (error) {
		throw failedRequest(error, options.timeoutMs);
	}
}

function failedRequest(error: unknown, timeoutMs: number): SimStudioError {
	const isTimeout = error instanceof Error && error.name === 'TimeoutError';
	if (isTimeout) {
		return new SimStudioError(`SIM did not answer within ${timeoutMs}ms`, 'TIMEOUT');
	}
	let message = String(error);
	if (error instanceof Error) {
		message = error.message;
	}
	return new SimStudioError(message, 'EXECUTION_ERROR');
}

/** The older routes refuse with `{ error, code }`, the v2 API with `{ error: { code, message } }`. */
async function errorFromAnswer(response: Response): Promise<SimStudioError> {
	const answer = await readErrorAnswer(response);
	const reason = answer.error;
	let message = `HTTP ${response.status}: ${response.statusText}`;
	let code = answer.code;
	const isTextReason = typeof reason === 'string' && reason !== '';
	if (isTextReason) {
		message = reason;
	}
	if (isErrorEnvelope(reason)) {
		message = reason.message ?? message;
		code = reason.code;
	}
	const isRateLimited = response.status === TOO_MANY_REQUESTS && code === undefined;
	if (isRateLimited) {
		code = 'RATE_LIMIT_EXCEEDED';
	}
	return new SimStudioError(message, code, response.status);
}

async function readErrorAnswer(response: Response): Promise<ErrorAnswer> {
	const answer: unknown = await response.json().catch(() => ({}));
	const isObject = typeof answer === 'object' && answer !== null;
	if (!isObject) {
		return {};
	}
	return answer as ErrorAnswer;
}

function isErrorEnvelope(value: unknown): value is ErrorEnvelope {
	return typeof value === 'object' && value !== null;
}
