/**
 * The plugin through the installed `unpdf` and `axios`, with a PDF built here and served by a local
 * HTTP server. The other suites replace both packages with doubles, so only this one sees an update
 * that changes how a PDF is read or how a redirect reaches the plugin's SSRF check. The address
 * check itself is replaced so that the local server's `/public/` paths count as public addresses and
 * every other path as a private one.
 */
import { startLocalApi, type LocalApi, type LocalApiReply } from '@ever-works/plugin/testing';
import type { PluginContext } from '@ever-works/plugin';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PdfExtractorPlugin } from '../pdf-extractor.plugin.js';
import { PdfTextExtractor } from '../pdf-text-extractor.js';

const localServer = vi.hoisted(() => ({ url: '' }));

vi.mock('@ever-works/plugin/helpers/ssrf-guard', async (importOriginal) => {
	const installed = await importOriginal<typeof import('@ever-works/plugin/helpers/ssrf-guard')>();
	return {
		...installed,
		isSafeWebhookUrl: (url: string) => url.startsWith(`${localServer.url}/public/`)
	};
});

const SOWING_NOTES = 'Sow tomato seeds in trays six weeks before the last frost and keep them warm. '.repeat(3).trim();
const POTTING_NOTES = 'Move each seedling to its own pot once it shows two true leaves. '.repeat(3).trim();

function pdfObjects(title: string, pageTexts: readonly string[]): string[] {
	const objects = [
		'',
		'<< /Type /Catalog /Pages 2 0 R >>',
		'',
		'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
	];
	const pageIds: number[] = [];
	for (const text of pageTexts) {
		const pageId = objects.length;
		const stream = `BT /F1 10 Tf 40 150 Td (${text}) Tj ET`;
		pageIds.push(pageId);
		objects.push(
			`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1600 300] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageId + 1} 0 R >>`
		);
		objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
	}
	const kids = pageIds.map((id) => `${id} 0 R`).join(' ');
	objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pageIds.length} >>`;
	objects.push(`<< /Title (${title}) >>`);
	return objects;
}

/** A small PDF with one line of Helvetica text on each wide page and a title in its document information. */
function buildPdf(title: string, pageTexts: readonly string[]): Buffer {
	const objects = pdfObjects(title, pageTexts);
	const infoId = objects.length - 1;
	const offsets: number[] = [];
	let pdf = '%PDF-1.4\n';
	for (let id = 1; id < objects.length; id++) {
		offsets.push(pdf.length);
		pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
	}
	const xrefStart = pdf.length;
	pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
	for (const offset of offsets) {
		pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
	}
	pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
	return Buffer.from(pdf, 'latin1');
}

const GARDEN_PDF = buildPdf('Garden notes', [SOWING_NOTES, POTTING_NOTES]);

function context(): PluginContext {
	return {
		logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
		events: { emit: vi.fn(), on: vi.fn(), off: vi.fn() },
		settings: {}
	} as unknown as PluginContext;
}

describe('PdfTextExtractor through the installed unpdf', () => {
	it('reads the text of each page, the page count and the title', async () => {
		const result = await new PdfTextExtractor().extractText(GARDEN_PDF);

		expect(result.numPages).toBe(2);
		expect(result.text).toBe(`${SOWING_NOTES}\n${POTTING_NOTES}`);
		expect(result.info).toMatchObject({ Title: 'Garden notes' });
	});

	it('keeps only the first pages when a page limit is set', async () => {
		const result = await new PdfTextExtractor().extractText(GARDEN_PDF, 1);

		expect(result.numPages).toBe(2);
		expect(result.text).toBe(SOWING_NOTES);
	});
});

describe('PdfExtractorPlugin through the installed axios and unpdf', () => {
	let api: LocalApi;
	let plugin: PdfExtractorPlugin;

	beforeEach(async () => {
		api = await startLocalApi((request) => answer(request.path));
		localServer.url = api.url;
		plugin = new PdfExtractorPlugin();
		await plugin.onLoad(context());
	});

	afterEach(async () => {
		await plugin.onUnload();
		await api.close();
	});

	function answer(path: string): LocalApiReply {
		const pdf = { body: GARDEN_PDF, headers: { 'content-type': 'application/pdf' } };
		const routes: Record<string, LocalApiReply> = {
			'/public/report.pdf': pdf,
			'/private/report.pdf': pdf,
			'/public/old-report.pdf': { status: 302, headers: { location: '/public/report.pdf' } },
			'/public/moved-report.pdf': { status: 302, headers: { location: '/private/report.pdf' } }
		};
		return routes[path] ?? { status: 404 };
	}

	it('downloads a PDF and returns the text of its pages', async () => {
		const result = await plugin.extract({ url: `${api.url}/public/report.pdf` });

		expect(result).toMatchObject({ success: true, content: `${SOWING_NOTES}\n${POTTING_NOTES}` });
		expect(api.requests.map((request) => request.path)).toEqual(['/public/report.pdf']);
	});

	it('follows a redirect to another public address', async () => {
		const result = await plugin.extract({ url: `${api.url}/public/old-report.pdf` });

		expect(result.success).toBe(true);
		expect(api.requests.map((request) => request.path)).toEqual(['/public/old-report.pdf', '/public/report.pdf']);
	});

	it('stops at a redirect to a private address before asking it', async () => {
		const result = await plugin.extract({ url: `${api.url}/public/moved-report.pdf` });

		expect(result.success).toBe(false);
		expect(result.error).toContain('Redirect blocked by SSRF guard');
		expect(api.requests.map((request) => request.path)).toEqual(['/public/moved-report.pdf']);
	});
});
