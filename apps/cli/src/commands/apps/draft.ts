import { resolve } from 'node:path';
import { githubRepo } from './install';
import { previewDraft, writeDraft } from './one';
import { usage, type AppResult } from './output';

interface DraftOptions {
    repository?: string;
    ref?: string;
    targetReport?: string[];
    json?: boolean;
}

interface Acceptance {
    fromDraft: string;
    starter?: string;
    port?: string;
    public?: boolean;
}

function nameArgs(name: string | undefined) {
    if (name === undefined) return [];
    if (!/^[a-z][a-z0-9-]{0,31}$/.test(name) || name.endsWith('-'))
        usage('Use up to 32 lowercase letters, digits and hyphens, beginning with a letter.');
    return ['--name', name];
}

/** The local reader never receives account credentials. Only the repository path uses the One workspace. */
export async function draftApp(name: string | undefined, options: DraftOptions) {
    const args = nameArgs(name);
    const reports = options.targetReport ?? [];
    if (options.repository === undefined) {
        if (options.ref !== undefined || reports.length)
            usage('Use --ref and --target-report only with --repository.');
        args.push('--dir', process.cwd());
    } else {
        args.push('--repository', githubRepo(options.repository));
        if (options.ref !== undefined) {
            if (
                !options.ref ||
                options.ref.startsWith('-') ||
                /[\s\p{Cc}]/u.test(options.ref) ||
                Buffer.byteLength(options.ref) > 255
            )
                usage('Supply a branch, tag or full commit without spaces or control characters.');
            args.push('--ref', options.ref);
        }
        if (reports.length > 16 || reports.some((path) => !path.trim()))
            usage('Supply up to 16 nonempty target report paths.');
        for (const file of reports) args.push('--target-report', resolve(file));
    }
    if (options.json) args.push('--json');
    return previewDraft(args, options.repository !== undefined);
}

export async function adoptDraft(name: string | undefined, options: Acceptance): Promise<AppResult> {
    if (options.starter !== undefined || options.port !== undefined || options.public)
        usage('A reviewed draft cannot be changed with --starter, --port or --public.');
    if (!/^sha256:[a-f0-9]{64}$/.test(options.fromDraft))
        usage('Supply the complete sha256: digest printed by a local works apps draft.');
    await writeDraft([
        ...nameArgs(name),
        '--dir',
        process.cwd(),
        '--from-draft',
        options.fromDraft,
    ]);
    return {
        data: { file: '.works/works.yml', digest: options.fromDraft },
        message: 'Added the reviewed private App document at .works/works.yml.',
        next: 'works apps check --rights',
    };
}
