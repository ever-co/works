import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BACKUP_EXCLUSIONS } from '../index.js';

/**
 * `workspace-backup.md` tells its reader that the archive carries this list word for word, so the
 * page and `BACKUP_EXCLUSIONS` have to say the same thing. Bold type and line wrapping may differ.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const BACKUP_DOC = resolve(HERE, '../../../../docs/features/workspace-backup.md');
const LIST_HEADING = '## What is never included';

function readListSection(): string {
	const page = readFileSync(BACKUP_DOC, 'utf8').replace(/\r\n/g, '\n');
	const start = page.indexOf(LIST_HEADING);
	expect(start, `"${LIST_HEADING}" is not a heading of ${BACKUP_DOC}`).toBeGreaterThan(-1);
	const afterHeading = page.slice(start + LIST_HEADING.length);
	const [section] = afterHeading.split('\n## ');
	return section;
}

/** The numbered entries, each with its indented continuation lines joined to it. */
function readListedExclusions(): string[] {
	const entries: string[] = [];
	for (const line of readListSection().split('\n')) {
		const numbered = /^\d+\. (.*)$/.exec(line);
		if (numbered) {
			entries.push(numbered[1]);
			continue;
		}
		const isContinuation = line.startsWith('  ') && entries.length > 0;
		if (isContinuation) {
			entries[entries.length - 1] += ` ${line.trim()}`;
		}
	}
	return entries.map((entry) => entry.replaceAll('**', ''));
}

describe('workspace-backup.md and the list an archive carries', () => {
	it('names the same exclusions, word for word and in the same order', () => {
		const summaries = BACKUP_EXCLUSIONS.map((exclusion) => exclusion.summary);

		expect(readListedExclusions()).toEqual(summaries);
	});
});
