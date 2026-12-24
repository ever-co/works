/**
 * The Actions runs port through the installed `octokit`, against a local HTTP server that answers
 * like the GitHub REST API. The other specs give the port a double, so only this suite sees an
 * Octokit update that changes how a request is sent or how an answer is read (octokit 5 sends
 * through fetch and decides from the content type whether `data` is text, JSON or bytes).
 */
import {
	refuseOutsideHosts,
	startLocalApi,
	type LocalApi,
	type LocalApiReply,
	type LocalApiRequest
} from '@ever-works/plugin/testing';
import { Octokit } from 'octokit';
import { afterEach, describe, expect, it } from 'vitest';
import { octokitActionsRunsPort } from '../runs/actions-runs.port.js';

const REPOSITORY = { owner: 'garden', repo: 'shop' };
const ZIP_BYTES = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);

describe('the Actions runs port through the installed Octokit', () => {
	let api: LocalApi;
	let restoreFetch: () => void;

	afterEach(async () => {
		restoreFetch();
		await api.close();
	});

	async function serve(answer: (request: LocalApiRequest) => LocalApiReply): Promise<void> {
		api = await startLocalApi(answer);
		restoreFetch = refuseOutsideHosts({ redirect: { 'api.github.com': api.url } }).restore;
	}

	function port() {
		return octokitActionsRunsPort(new Octokit({ auth: 'test-token' }));
	}

	function answerRun(request: LocalApiRequest): LocalApiReply {
		const base = '/repos/garden/shop/actions';
		if (request.path === `${base}/workflows/ever-works-build.yml/dispatches`) {
			return { status: 204 };
		}
		if (request.path === `${base}/runs/42`) {
			return { body: { id: 42, status: 'completed', conclusion: 'success', head_sha: 'abc123' } };
		}
		if (request.path === `${base}/runs/42/jobs`) {
			return { body: { total_count: 1, jobs: [{ id: 7, name: 'build', status: 'completed' }] } };
		}
		if (request.path === `${base}/jobs/7/logs`) {
			return { status: 302, headers: { location: `${api.url}/blobs/job-7.txt` } };
		}
		if (request.path === '/blobs/job-7.txt') {
			return { status: 206, body: 'step 3: image pushed\n', headers: { 'content-type': 'text/plain' } };
		}
		if (request.path === `${base}/artifacts/99/zip`) {
			return { status: 302, headers: { location: `${api.url}/blobs/artifact-99.zip` } };
		}
		if (request.path === '/blobs/artifact-99.zip') {
			return { body: ZIP_BYTES, headers: { 'content-type': 'application/zip' } };
		}
		return { status: 404, body: { message: 'Not Found' } };
	}

	it('dispatches the workflow and reads the run, its jobs, the end of a log and the result archive', async () => {
		await serve(answerRun);
		const runs = port();

		await runs.dispatchWorkflow({
			repository: REPOSITORY,
			workflowFile: 'ever-works-build.yml',
			ref: 'main',
			inputs: { commit: 'abc123' }
		});
		const run = await runs.getWorkflowRun({ repository: REPOSITORY, runId: 42 });
		const jobs = await runs.listRunJobs({ repository: REPOSITORY, runId: 42 });
		const tail = await runs.downloadJobLogTail?.({ repository: REPOSITORY, jobId: 7, maxBytes: 2048 });
		const archive = await runs.downloadArtifactZip({ repository: REPOSITORY, artifactId: 99 });

		expect(run).toMatchObject({ id: 42, conclusion: 'success' });
		expect(jobs).toEqual([{ id: 7, name: 'build', status: 'completed' }]);
		expect(new TextDecoder().decode(tail?.bytes)).toBe('step 3: image pushed\n');
		expect(tail?.partial).toBe(true);
		expect(archive).toEqual(ZIP_BYTES);
		const [dispatch, , jobsRequest, logRequest, logBlob] = api.requests;
		expect(dispatch).toMatchObject({ method: 'POST', json: { ref: 'main', inputs: { commit: 'abc123' } } });
		expect(dispatch.headers.authorization).toBe('token test-token');
		expect(jobsRequest.query.get('per_page')).toBe('100');
		expect(logRequest.headers.range).toBe('bytes=-2048');
		expect(logBlob.path).toBe('/blobs/job-7.txt');
	});

	it('answers "no such run" and "nothing new" the way the contract says', async () => {
		await serve((request) => {
			if (request.path.endsWith('/workflows/ever-works-build.yml/runs')) {
				return { status: 304, headers: { etag: 'W/"runs-1"' } };
			}
			return { status: 404, body: { message: 'Not Found' } };
		});
		const runs = port();

		const missing = await runs.getWorkflowRun({ repository: REPOSITORY, runId: 404 });
		const unchanged = await runs.listWorkflowRunsConditional?.({
			repository: REPOSITORY,
			workflowFile: 'ever-works-build.yml',
			perPage: 10,
			etag: 'W/"runs-1"'
		});

		expect(missing).toBeNull();
		expect(unchanged).toEqual({ notModified: true, etag: 'W/"runs-1"', runs: [] });
		expect(api.requests[1].headers['if-none-match']).toBe('W/"runs-1"');
	});

	it('still fails when GitHub refuses the token', async () => {
		await serve(() => ({ status: 401, body: { message: 'Bad credentials' } }));

		await expect(port().listRunJobs({ repository: REPOSITORY, runId: 42 })).rejects.toMatchObject({
			status: 401,
			message: expect.stringContaining('Bad credentials')
		});
	});
});
