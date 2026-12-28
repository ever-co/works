import type { GitFacadeOptions, GitFacadeService } from '../../facades/git.facade';
import { parseWorksYaml } from '../../works-config/works-yaml';
import type { SiteCopy } from '../site-content/site-copy-marks';
import { SITE_CONTENT_FILE } from './data-repository';

/** The commit of a Work's first run, before its items are written. */
export const FIRST_RUN_COMMIT = 'init repository';
/** The commit of every later run, before its items are written. */
export const LATER_RUN_COMMIT = 'update items';
/** The title of a run's pull request starts like this, and so does its commit when it is squashed. */
export const RUN_PULL_REQUEST_TITLE = 'Update data - ';

/** How far back the history of the file is searched. */
const COMMITS_SEARCHED = 100;

function isRunCommit(message: string): boolean {
    const [title] = message.split('\n');
    const isCommitOfRun = [FIRST_RUN_COMMIT, LATER_RUN_COMMIT].includes(title.trim());
    return isCommitOfRun || title.startsWith(RUN_PULL_REQUEST_TITLE);
}

function textOf(file: { content: string; encoding: string }): string {
    if (file.encoding === 'base64') {
        return Buffer.from(file.content, 'base64').toString('utf-8');
    }
    return file.content;
}

/**
 * The copy as the last run left it, read from the history of `site.yml` on the provider: for a
 * copy written before runs left marks next to it. Null when no run is found that wrote it.
 */
export async function lastGeneratedSiteCopy(
    git: GitFacadeService,
    repository: { owner: string; repo: string },
    options: GitFacadeOptions,
): Promise<SiteCopy | null> {
    const { owner, repo } = repository;
    const commits = await git.listFileCommits(
        owner,
        repo,
        SITE_CONTENT_FILE,
        options,
        COMMITS_SEARCHED,
    );
    const lastRun = commits.find((commit) => isRunCommit(commit.message));
    if (!lastRun) {
        return null;
    }
    const file = await git.getFileContent(owner, repo, SITE_CONTENT_FILE, options, lastRun.sha);
    if (!file) {
        return null;
    }
    const copy: unknown = parseWorksYaml(textOf(file), SITE_CONTENT_FILE);
    if (!copy || typeof copy !== 'object' || Array.isArray(copy)) {
        return null;
    }
    return copy as SiteCopy;
}
