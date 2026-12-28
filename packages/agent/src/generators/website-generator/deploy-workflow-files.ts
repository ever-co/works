import * as fs from 'node:fs/promises';
import * as path from 'node:path';

const WORKFLOWS_PATH = ['.github', 'workflows'] as const;

/** `uses: ./.github/workflows/<file>`: a workflow of the same repository that the file calls. */
const CALLED_WORKFLOW = /\buses:\s*['"]?\.\/\.github\/workflows\/([\w.-]+\.ya?ml)/g;

/**
 * Brings the named deploy workflows of a template checkout, and the workflows they call, into a
 * website checkout. Every other file of the website stays as it is.
 *
 * @returns the changed files, as paths in the repository; empty when they were the same already.
 */
export async function copyDeployWorkflows(
    templateDir: string,
    websiteDir: string,
    workflowFiles: readonly string[],
): Promise<string[]> {
    const workflows = await readDeployWorkflows(templateDir, workflowFiles);
    if (workflows.size === 0) {
        return [];
    }

    const targetDir = await makeWorkflowsDir(websiteDir);
    const changed: string[] = [];
    for (const [name, content] of workflows) {
        const target = path.join(targetDir, name);
        const current = await readRegularFile(target);
        if (current === content) {
            continue;
        }
        await fs.writeFile(target, content);
        changed.push([...WORKFLOWS_PATH, name].join('/'));
    }
    return changed;
}

async function readDeployWorkflows(
    templateDir: string,
    workflowFiles: readonly string[],
): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    const sourceDir = await realWorkflowsDir(templateDir);
    if (!sourceDir) {
        return found;
    }

    // A Set also visits the names added while it is read, each one once.
    const names = new Set(workflowFiles);
    for (const name of names) {
        const content = await readRegularFile(path.join(sourceDir, name));
        if (content === null) {
            continue;
        }
        found.set(name, content);
        for (const [, called] of content.matchAll(CALLED_WORKFLOW)) {
            names.add(called);
        }
    }
    return found;
}

/** The workflows folder, `null` when there is none. A link in its place is refused, not followed. */
async function realWorkflowsDir(root: string): Promise<string | null> {
    let dir = root;
    for (const part of WORKFLOWS_PATH) {
        dir = path.join(dir, part);
        const entry = await entryAt(dir);
        if (!entry) {
            return null;
        }
        if (!entry.isDirectory()) {
            throw new Error(`${WORKFLOWS_PATH.join('/')} is not a plain folder in the repository`);
        }
    }
    return dir;
}

async function makeWorkflowsDir(root: string): Promise<string> {
    const existing = await realWorkflowsDir(root);
    if (existing) {
        return existing;
    }
    const dir = path.join(root, ...WORKFLOWS_PATH);
    await fs.mkdir(dir, { recursive: true });
    return dir;
}

/** The text of a file, `null` when there is none. A link in its place is refused, not followed. */
async function readRegularFile(file: string): Promise<string | null> {
    const entry = await entryAt(file);
    if (!entry) {
        return null;
    }
    if (!entry.isFile()) {
        throw new Error(`${path.basename(file)} is not a plain file in the repository`);
    }
    return fs.readFile(file, 'utf8');
}

async function entryAt(target: string) {
    try {
        return await fs.lstat(target);
    } catch (error) {
        const isMissing = (error as NodeJS.ErrnoException).code === 'ENOENT';
        if (isMissing) {
            return null;
        }
        throw error;
    }
}
