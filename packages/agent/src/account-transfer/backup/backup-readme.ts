import {
    BACKUP_DOMAINS,
    type BackupManifest,
    type BackupOmissionReason,
} from '@ever-works/contracts';

/**
 * Workspace backup (AW-22) — the `README.md` inside every archive.
 *
 * Someone who unzips this file two years from now has our manifest and no
 * context. This page is the context: what the archive is, when it was taken,
 * what each folder holds, what is deliberately absent, what can be put back,
 * and how long our own copy lasted.
 *
 * Deliberately English-only and deliberately short (under 400 words, spec
 * FR-26). It is a file inside the archive, not interface copy: the card and
 * the coverage drawer render their own translated strings. Keeping it plain
 * is the point — a reference nobody finishes reading answers nothing.
 */

export interface BuildBackupReadmeInput {
    readonly manifest: BackupManifest;
    /** Retention in force at the time the archive was produced (spec FR-28, FR-47). */
    readonly retentionDays: number;
    /** Where the published field reference lives. */
    readonly formatReferenceUrl: string;
}

export function buildReadme(input: BuildBackupReadmeInput): string {
    const { manifest } = input;
    const restorable = BACKUP_DOMAINS.filter((domain) => domain.restorability === 'restorable');
    const recordOnly = BACKUP_DOMAINS.filter((domain) => domain.restorability === 'record-only');
    const partly = BACKUP_DOMAINS.filter((domain) => domain.restorability === 'partly-restorable');
    const names = (keys: ReadonlyArray<{ key: string }>) =>
        keys.map((entry) => entry.key).join(', ');

    return `# Your Ever Works workspace backup

This is a backup copy of the workspace **${manifest.workspace.displayName}**, taken on
${manifest.producedAt} by ${manifest.account.displayName} (${manifest.account.email}).
Archive format ${manifest.formatVersion}, written by build ${manifest.producedBy.build}.

## What is in here

- \`manifest.json\` — per section: record counts, what was trimmed, what a restore could recreate.
- \`data/\` — one folder per section, newline-delimited JSON, UTF-8, oldest first.
- \`files/\` — uploaded documents and attachments, at \`files/<id>/<original filename>\`.
  ${omittedLine(manifest)}
- \`checksums.txt\` — a SHA-256 for every other file. Verify with
  \`sha256sum -c checksums.txt\`.

## What is not in here

${manifest.exclusions.map((exclusion) => `- ${exclusion.summary}`).join('\n')}

This file is **not encrypted**. It holds your workspace's content, though never your passwords,
API keys or connection credentials.

## What can be put back

- Recreated: ${names(restorable)}.
- Partly recreated: ${names(partly)} — settings and addresses only.
- Record only: ${names(recordOnly)}.

## Our copy

We deleted it ${input.retentionDays} days after it was produced. Yours has no expiry.

Field reference: ${input.formatReferenceUrl}
`;
}

/** In the order the README names them, short because of its word limit. */
const OMISSION_TEXTS: ReadonlyArray<readonly [BackupOmissionReason, string]> = [
    ['size_limit', 'too large'],
    ['file_missing', 'gone'],
    ['unreadable', 'damaged or cut short'],
];

/** How many files are not whole and why, and where their names are. */
function omittedLine(manifest: BackupManifest): string {
    const { omitted } = manifest.files;
    if (omitted.length === 0) {
        return 'Every uploaded file that had bytes is included.';
    }

    const parts: string[] = [];
    for (const [reason, text] of OMISSION_TEXTS) {
        const count = omitted.filter((omission) => omission.reason === reason).length;
        if (count > 0) {
            parts.push(`${count} ${text} (\`${reason}\`)`);
        }
    }
    return `Missing files: ${parts.join(', ')}. See \`files.omitted\` in \`manifest.json\`.`;
}

/** Word count as the spec FR-26 ceiling measures it. */
export function countReadmeWords(readme: string): number {
    return readme.split(/\s+/).filter(Boolean).length;
}
