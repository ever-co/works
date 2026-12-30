import * as fs from 'node:fs/promises';

/**
 * Whether a checkout of a template branch holds any file besides `.git`. A branch whose last
 * commit removed every file, or a template repository with no commit, clones to an empty
 * checkout, and copying or pushing it would empty the website.
 */
export async function templateCheckoutHasFiles(dir: string): Promise<boolean> {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries.some((entry) => entry.name !== '.git');
}
