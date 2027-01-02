/**
 * GitHub's repository-name alphabet. A Work's slug names its repositories (`<slug>-data`,
 * `<slug>-website`), so an import creates a Work only under a slug made of these signs. Capitals
 * and dots stay accepted: a file that carries them imports today and its Work opens, because the
 * Work's page is addressed by its id.
 */
const REPOSITORY_NAME_SIGNS = /^[A-Za-z0-9._-]+$/;

/** In the alphabet, but they name a folder and its parent, never a repository. */
const FOLDER_ONLY_NAMES: ReadonlySet<string> = new Set(['.', '..']);

/** Whether an import may create a Work under this slug. */
export function isImportableWorkSlug(slug: unknown): slug is string {
    if (typeof slug !== 'string') {
        return false;
    }
    const usesRepositoryNameSigns = REPOSITORY_NAME_SIGNS.test(slug);
    const namesOnlyAFolder = FOLDER_ONLY_NAMES.has(slug);
    return usesRepositoryNameSigns && !namesOnlyAFolder;
}

/** The warning of an import that leaves a Work out because of its slug. */
export function unusableWorkSlugWarning(name: unknown, slug: unknown): string {
    return (
        `${workLabel(name)} was not imported: its slug "${textOf(slug)}" can't name its ` +
        'repositories. Change the slug in the file to letters, digits, dots, hyphens or ' +
        'underscores, then import the file again.'
    );
}

function workLabel(name: unknown): string {
    const text = textOf(name);
    if (text.length === 0) {
        return 'A Work';
    }
    return `The Work "${text}"`;
}

function textOf(value: unknown): string {
    if (typeof value !== 'string') {
        return '';
    }
    return value;
}
